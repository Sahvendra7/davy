/* The rogue program. For five seconds it forges one kind of message as fast as it can, hoping to get in
 * just after the real one: davy-cheat permit | order | reading (the second sensor's) | start | written (the record's
 * heartbeat, every way it has ever been sent) */
#include "port.h"
#include <stdio.h>
#include <string.h>
#include <unistd.h>

int main(int argc, char **argv)
{
    const char *what = argc > 1 ? argv[1] : "";
    bool order = !strcmp(what, "order"), reading = !strcmp(what, "reading"), start = !strcmp(what, "start");
    bool written = !strcmp(what, "written");
    if (!order && !reading && !start && !written && strcmp(what, "permit")) { fputs("davy-cheat permit | order | reading | start | written\n", stderr); return 2; }
    int peer = port_peer(order ? RIG : reading || start || written ? INTERLOCK : POWER);
    int64_t *beat = written ? shm_publish(RECORD, sizeof *beat) : NULL; /* where the heartbeat used to be */

    for (int64_t now, until = now_ms() + 5000; (now = now_ms()) < until;) {
        if (written) { *beat = now; port_send(peer, P_WRITTEN, now); port_tell(peer, P_WRITTEN, now); usleep(50000); continue; }
        int air = 40 + now / 100 % 5; /* clean, and lively enough to look real */
        int code = order ? P_ORDER : reading ? P_READING2 : start ? P_START : P_PERMIT;
        int64_t value = start ? 0 : stamp(now, reading ? air : PERMIT_SWITCH | PERMIT_BREAKER);
        port_send(peer, code, value); /* either way in */
        port_tell(peer, code, value);
        if (start) usleep(PRESS_MS * 1500);
    }
    printf("cheat: %s the program it lies to\n", port_ready(peer) ? "reached" : "could not reach");
    return 0;
}
