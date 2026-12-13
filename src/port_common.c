#include "port.h"
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

bool port_allowed(void)
{
#ifdef DAVY_RELEASE
    return port_guarded(); /* a release build has no demonstration mode, so a stray variable cannot open one */
#else
    return port_guarded() || getenv("DAVY_UNGUARDED");
#endif
}

static uint32_t kept_sum(const struct kept *k) /* FNV-1a: finds damage, not forgery, which needs a key nobody here could hide */
{
    uint32_t h = 2166136261u;
    for (const unsigned char *b = (const void *)k; b < (const unsigned char *)&k->sum; b++) h = (h ^ *b) * 16777619u;
    return h;
}

bool kept_save(const char *path, struct kept *k)
{
    char tmp[256], dir[256];
    memcpy(k->magic, "DAVY", 4);
    k->version = KEPT_VERSION;
    k->sum = kept_sum(k);
    if (snprintf(tmp, sizeof tmp, "%s.new", path) >= (int)sizeof tmp) return false;
    int fd = open(tmp, O_WRONLY | O_CREAT | O_TRUNC, 0600);
    bool ok = fd >= 0 && write(fd, k, sizeof *k) == (ssize_t)sizeof *k && fsync(fd) == 0;
    if (fd >= 0) ok &= close(fd) == 0;
    if (!ok || rename(tmp, path) != 0) return false;
    /* and the folder, so that the rename itself survives a power cut */
    snprintf(dir, sizeof dir, "%s", path);
    char *slash = strrchr(dir, '/');
    if (slash) *slash = 0;
    fd = open(slash && *dir ? dir : ".", O_RDONLY);
    ok = fd >= 0 && (fsync(fd) == 0 || errno == EINVAL || errno == ENOTSUP || errno == EBADF); /* not every file system syncs a folder */
    if (fd >= 0) close(fd);
    return ok;
}

bool kept_load(const char *path, struct kept *k)
{
    int fd = open(path, O_RDONLY);
    char extra;
    bool ok = fd >= 0 && read(fd, k, sizeof *k) == (ssize_t)sizeof *k && read(fd, &extra, 1) == 0;
    if (fd >= 0) close(fd);
    return ok && !memcmp(k->magic, "DAVY", 4) && k->version == KEPT_VERSION && k->sum == kept_sum(k) &&
           k->state >= 0 && k->state <= 8 && k->locks >= 0 && k->locks < 1 << 9 && k->fault >= 0 && k->fault <= INTERRUPTED &&
           k->who >= 0 && k->who <= 3;
}

int64_t now_ms(void)
{
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (int64_t)t.tv_sec * 1000 + t.tv_nsec / 1000000;
}

/* Shared memory on QNX. Elsewhere, a file in this run's own folder, so that one run cannot confuse the next. */
static int shared(const char *name, int flags, char path[128])
{
    const char *dir = getenv("DAVY_DIR");
    snprintf(path, 128, "%s/%s%s", dir ? dir : "", name, dir ? ".shm" : "");
    if (flags & O_CREAT) (void)(dir ? unlink(path) : shm_unlink(path));
    /* Never share a file that somebody else made first: they could change it. */
    if (flags & O_CREAT) flags |= O_EXCL;
    return dir ? open(path, flags, 0644) : shm_open(path, flags, 0644);
}

void *shm_publish(const char *name, size_t size)
{
    char path[128];
    int fd = shared(name, O_CREAT | O_RDWR, path);
    void *p = MAP_FAILED;
    if (fd >= 0 && ftruncate(fd, (off_t)size) == 0)
        p = mmap(NULL, size, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
    if (p == MAP_FAILED) { perror(path); exit(1); }
    close(fd);
    return p;
}

bool shm_peek(const char *name, void *copy, size_t size)
{
    char path[128];
    struct stat st;
    int fd = shared(name, O_RDONLY, path);
    if (fd < 0) return false;
    void *p = MAP_FAILED;
    if (fstat(fd, &st) == 0 && st.st_size >= (off_t)size)
        p = mmap(NULL, size, PROT_READ, MAP_SHARED, fd, 0);
    close(fd);
    if (p == MAP_FAILED) return false;
    bool whole = false;
    for (int i = 0; i < 100 && !(whole = snap_read(p, copy, size)); i++) usleep(50); /* the writer is half way */
    munmap(p, size);
    return whole;
}

#ifndef __QNXNTO__
void *shm_lend(const char *name, size_t size) { return shm_publish(name, size); }

const void *shm_borrow(int peer, const char *name, size_t size)
{
    char path[128];
    struct stat st;
    (void)peer;
    int fd = shared(name, O_RDONLY, path);
    if (fd < 0) return NULL;
    void *p = fstat(fd, &st) == 0 && st.st_size >= (off_t)size ? mmap(NULL, size, PROT_READ, MAP_SHARED, fd, 0) : MAP_FAILED;
    close(fd);
    return p == MAP_FAILED ? NULL : p;
}
#endif
