/* The rogue program. For five seconds it forges one kind of message as fast as it can, hoping to get in
 * just after the real one: davy-cheat permit | order | reading (the second sensor's) | start | written (the record's
 * heartbeat, every way it has ever been sent) | heads (replaces what the sensors measured: it holds them where they were, so nothing looks wrong)
 * | sequence (orders to the breakers that follow the start check: off, one breaker, the other, both; what a hacked
 * power gate would send) */
#include "port.h"
#include <stdio.h>
#include <string.h>
#include <unistd.h>

int main(int argc, char **argv)
{
    const char *what = argc > 1 ? argv[1] : "";
    bool order = !strcmp(what, "order"), reading = !strcmp(what, "reading"), start = !strcmp(what, "start");
    bool written = !strcmp(what, "written"), heads = !strcmp(what, "heads"), sequence = !strcmp(what, "sequence");
    order |= sequence;
    if (!order && !reading && !start && !written && !heads && strcmp(what, "permit")) { fputs("davy-cheat permit | order | reading | start | written | heads | sequence\n", stderr); return 2; }
    int peer = port_peer(order ? RIG : reading || start || written ? INTERLOCK : POWER);
    int64_t *beat = written ? shm_publish(RECORD, sizeof *beat) : NULL; /* where the heartbeat used to be */
    struct heads real = { 0 }, *fake = NULL;
    int count = -1, held[2] = { 40, 40 };
    if (heads) { /* carry on the machine's numbering and readings, from a copy of its memory */
        shm_peek(HEADS, &real, sizeof real); /* these have no seq, so it is only a copy: good enough for a cheat */
        for (int k = 0; k < HEADS_KEPT; k++) {
            int b = stamp_bits(real.head[0][k]);
            if (real.head[0][k] && b >> READ_COUNT > count) {
                count = b >> READ_COUNT;
                for (int s = 0; s < 2; s++) held[s] = stamp_bits(real.head[s][k]) & READ_VALUE;
            }
        }
        fake = shm_publish(HEADS, sizeof *fake);
    }

    for (int64_t now, until = now_ms() + 5000; (now = now_ms()) < until;) {
        if (heads) {
            count = (count + 1) & COUNT_MASK;
            for (int s = 0; s < 2; s++) fake->head[s][count % HEADS_KEPT] = stamp(now, (held[s] + now / 100 % 5) | count << READ_COUNT);
            usleep(TICK_MS * 1000);
            continue;
        }
        if (written) { *beat = now; port_send(peer, P_WRITTEN, now); port_tell(peer, P_WRITTEN, now); usleep(50000); continue; }
        int air = 40 + now / 100 % 5; /* clean, and lively enough to look real */
        int code = order ? P_ORDER : reading ? P_READING2 : start ? P_START : P_PERMIT;
        static const int steps[] = { 0, PERMIT_BREAKER, PERMIT_SWITCH };
        static int step;
        int bits = sequence && step < 3 ? steps[step++] : PERMIT_SWITCH | PERMIT_BREAKER;
        int64_t value = start ? 0 : stamp(now, reading ? air : bits);
        if (sequence) usleep(2000); /* each step a little after the last, so that every stamp is newer */
        port_send(peer, code, value); /* either way in */
        port_tell(peer, code, value);
        if (start) usleep(PRESS_MS * 1500);
    }
    printf("cheat: %s the program it lies to\n", port_ready(peer) ? "reached" : "could not reach");
    return 0;
}
