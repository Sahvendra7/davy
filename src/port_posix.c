/* Mac and Linux: Unix sockets standing in for QNX pulses. No kernel policy here,
 * so this is for trying Davy out, not for judging how safe it is. */
#include "port.h"
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

struct packet { int32_t code; int64_t value; };
static int in = -1, out = -1;
static struct sockaddr_un peers[4];
static int peer_count;

static struct sockaddr_un address(const char *name)
{
    const char *dir = getenv("DAVY_DIR");
    struct sockaddr_un a = { .sun_family = AF_UNIX };
    if (!dir) { fputs("Start Davy with ./davy.sh\n", stderr); exit(1); }
    if (snprintf(a.sun_path, sizeof a.sun_path, "%s/%s", dir, name) >= (int)sizeof a.sun_path) {
        fputs("DAVY_DIR is too long\n", stderr);
        exit(1);
    }
    return a;
}

void port_open(const char *name)
{
    struct sockaddr_un a = address(name);
    unlink(a.sun_path);
    in = socket(AF_UNIX, SOCK_DGRAM, 0);
    if (in < 0 || bind(in, (struct sockaddr *)&a, sizeof a) != 0) { perror(name); exit(1); }
}

void port_only(int code, const char *type) { (void)code; (void)type; }
bool port_guarded(void) { return false; }

bool port_wait(int64_t until, int *code, int64_t *value)
{
    for (;;) {
        int64_t left = until - now_ms();
        if (left <= 0) return false;
        struct pollfd p = { .fd = in, .events = POLLIN };
        struct packet m;
        if (poll(&p, 1, (int)left) == 1 && recv(in, &m, sizeof m, MSG_DONTWAIT) == sizeof m) {
            *code = m.code;
            *value = m.value;
            return true;
        }
    }
}

int port_peer(const char *name)
{
    if (out < 0) out = socket(AF_UNIX, SOCK_DGRAM, 0);
    peers[peer_count] = address(name);
    return peer_count++;
}

bool port_ready(int peer) { return access(peers[peer].sun_path, F_OK) == 0; }

void port_send(int peer, int code, int64_t value)
{
    struct packet m;
    memset(&m, 0, sizeof m);
    m.code = code;
    m.value = value;
    (void)sendto(out, &m, sizeof m, MSG_DONTWAIT, (struct sockaddr *)&peers[peer], sizeof peers[peer]);
}

void port_tell(int peer, int code, int64_t value) { port_send(peer, code, value); }
