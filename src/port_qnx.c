/* QNX 8.0: named channels and pulses. Pulses never block the sender. */
#include "port.h"
#include <errno.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <fcntl.h>
#include <sys/mman.h>
#include <secpol/secpol.h>
#include <sys/dispatch.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>
#include <unistd.h>

/* What port_tell() sends. */
struct message { uint16_t type; int code; int64_t value; };
enum { MESSAGE = _IO_MAX + 1 };

static int chid = -1;
static struct peer { const char *name; _Atomic int coid; atomic_bool broken; } peers[4];
static int peer_count;

void port_open(const char *name)
{
    /* Fixed priority: otherwise a pulse from a low-priority program drags the receiver down to it. */
    chid = ChannelCreate(_NTO_CHF_FIXED_PRIORITY | _NTO_CHF_DISCONNECT);
    dispatch_t *d = chid == -1 ? NULL : dispatch_create_channel(chid, 0);
    if (!d || !name_attach(d, name, 0)) { perror(name); exit(1); }
}

/* The policy says who may connect, but a program may connect for one message and then send another.
 * So for the ones that matter, we ask the kernel who sent it. A program cannot lie about its type. */
static struct { int code; uint32_t type; } only[8]; /* davy-rig uses all 8 */
static int only_count;

void port_only(int code, const char *type)
{
    if (secpol_type_id() == 0) return; /* running without a policy */
    if (only_count == sizeof only / sizeof *only) { fputs("port_only: no room; make only[] bigger\n", stderr); exit(1); }
    only[only_count].code = code;
    uint32_t id = secpol_get_type_id(NULL, type);
    if (id == SECPOL_INVALID_TYPE) { perror(type); exit(1); }
    only[only_count++].type = id;
}

bool port_guarded(void) { return secpol_type_id() != 0; }

static bool welcome(int code, int scoid) /* a code may be allowed to several types */
{
    uint32_t type = SECPOL_INVALID_TYPE;
    bool asked = false;
    for (int i = 0; i < only_count; i++) {
        if (only[i].code != code) continue;
        if (!asked) {
            struct _client_info *who;
            if (ConnectClientInfoExt(scoid, &who, _NTO_CLIENTINFO_GETGROUPS | _NTO_CLIENTINFO_GETTYPEID) == -1) return false;
            /* The type comes right after the groups. */
            if (who->flags & _NTO_CI_FULL_GROUPS) type = (uint32_t)who->cred.grouplist[who->cred.ngroups];
            ClientInfoExtFree(&who);
            asked = true;
        }
        if (type == only[i].type) return true;
    }
    return !asked;
}

static int lent = -1; /* the memory with no name, if this program lends one */

void *shm_lend(const char *name, size_t size)
{
    lent = shm_open(SHM_ANON, O_RDWR | O_CREAT, 0600);
    void *p = MAP_FAILED;
    if (lent >= 0 && ftruncate(lent, (off_t)size) == 0) p = mmap(NULL, size, PROT_READ | PROT_WRITE, MAP_SHARED, lent, 0);
    if (p == MAP_FAILED) { perror(name); exit(1); }
    return p;
}

bool port_wait(int64_t until, int *code, int64_t *value)
{
    union { uint16_t type; struct _pulse pulse; struct message message; } m;
    struct _msg_info info;
    for (;;) {
        int64_t left = until - now_ms();
        if (left <= 0) return false;
        uint64_t ns = (uint64_t)left * 1000000;
        TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, NULL, &ns, NULL);
        rcvid_t id = MsgReceive(chid, &m, sizeof m, &info);
        if (id == -1) {
            if (errno == ETIMEDOUT) return false;
            if (errno != EINTR) { perror("MsgReceive"); exit(1); }
        } else if (id > 0) {
            /* Never leave a caller waiting for a reply. */
            if (m.type == _IO_CONNECT) MsgReply(id, EOK, NULL, 0);
            else if (m.type == MESSAGE && info.msglen == sizeof m.message) {
                bool ok = welcome(m.message.code, info.scoid); /* ask while the sender must wait, and so cannot leave */
                if (m.message.code == P_LEND) { /* a read-only handle that only that process can use, once */
                    shm_handle_t h = 0;
                    if (!ok || lent < 0 || shm_create_handle(lent, info.pid, O_RDONLY, &h, 0) == -1) h = 0;
                    MsgReply(id, EOK, &h, sizeof h);
                    continue;
                }
                MsgReply(id, EOK, NULL, 0);
                if (!ok) continue;
                *code = m.message.code;
                *value = m.message.value;
                return true;
            }
            else MsgError(id, ENOSYS);
        } else if (m.pulse.code == _PULSE_CODE_DISCONNECT) {
            ConnectDetach(m.pulse.scoid);
        } else if (m.pulse.code >= _PULSE_CODE_MINAVAIL && welcome(m.pulse.code, m.pulse.scoid)) {
            *code = m.pulse.code;
            *value = m.pulse.value.sival_long;
            return true;
        }
    }
}

/* Opening a name can block if the other program is stuck, so it gets its own thread. */
static void *connector(void *arg)
{
    struct peer *p = arg;
    for (;; usleep(200000)) {
        if (p->coid >= 0 && !p->broken) continue;
        if (p->coid >= 0) { name_close(p->coid); p->coid = -1; }
        int c = name_open(p->name, 0);
        if (c >= 0) { p->broken = false; p->coid = c; }
    }
    return NULL;
}

int port_peer(const char *name)
{
    struct peer *p = &peers[peer_count];
    p->name = name;
    p->coid = -1;
    pthread_t t;
    if (pthread_create(&t, NULL, connector, p) != 0) { fputs("no thread\n", stderr); exit(1); }
    return peer_count++;
}

bool port_ready(int peer) { return peers[peer].coid >= 0 && !peers[peer].broken; }

void port_send(int peer, int code, int64_t value)
{
    struct peer *p = &peers[peer];
    if (port_ready(peer) && MsgSendPulse(p->coid, -1, code, value) == -1 && errno != EAGAIN && errno != EPERM)
        p->broken = true;
}

void port_tell(int peer, int code, int64_t value)
{
    struct message m = { .type = MESSAGE, .code = code, .value = value };
    uint64_t second = 1000000000;
    if (!port_ready(peer)) return;
    TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY, NULL, &second, NULL);
    /* A long-lived sender (the recorder) must reconnect after the receiver restarts. A timeout is not a broken line. */
    if (MsgSend(peers[peer].coid, &m, sizeof m, NULL, 0) == -1 && errno != ETIMEDOUT) peers[peer].broken = true;
}

const void *shm_borrow(int peer, const char *name, size_t size)
{
    struct message m = { .type = MESSAGE, .code = P_LEND };
    shm_handle_t h = 0;
    uint64_t second = 1000000000;
    (void)name;
    if (!port_ready(peer)) return NULL;
    TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY, NULL, &second, NULL);
    if (MsgSend(peers[peer].coid, &m, sizeof m, &h, sizeof h) == -1) { if (errno != ETIMEDOUT) peers[peer].broken = true; return NULL; }
    int fd = h ? shm_open_handle(h, O_RDONLY) : -1;
    void *p = fd < 0 ? MAP_FAILED : mmap(NULL, size, PROT_READ, MAP_SHARED, fd, 0);
    if (fd >= 0) close(fd);
    return p == MAP_FAILED ? NULL : p;
}
