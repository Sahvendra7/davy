#include "port.h"
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

bool port_allowed(void) { return port_guarded() || getenv("DAVY_UNGUARDED"); }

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
