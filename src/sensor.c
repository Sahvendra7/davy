/* One gas sensor's own program, run as its own user. Built twice, with SENSOR 1 and 2, so that neither can speak for
 * the other. Like a driver reading its hardware, it reads what its sensor measured, in memory the machine lends it
 * read-only. It passes each reading on to the interlock, in order, in a message that QNX says came from this program. */
#include "port.h"
#include <sys/mman.h>
#include <unistd.h>

static int count_of(int64_t v) { return stamp_bits(v) >> READ_COUNT & COUNT_MASK; }
static bool newer(int a, int b) { int d = (a - b) & COUNT_MASK; return d && d < COUNT_MASK / 2; }

int main(void)
{
    int rig = port_peer(RIG), interlock = port_peer(INTERLOCK), last = -1;
    const struct heads *h = NULL;
    int64_t heard = 0;
    for (;; usleep(TICK_MS * 1000 / 10)) { /* within a tenth of a tick: Davy times everything by the tick */
        /* Nothing new for a while: the machine may have restarted with new memory. Borrow it again. */
        if (!h || now_ms() - heard > STALE_MS) {
            if (h) munmap((void *)h, sizeof *h);
            h = shm_borrow(rig, HEADS, sizeof *h);
            heard = now_ms();
            last = -1;
            if (!h) continue;
        }
        const int64_t *kept = h->head[SENSOR - 1];
        int64_t next = __atomic_load_n(&kept[(last + 1) % HEADS_KEPT], __ATOMIC_ACQUIRE);
        if (last < 0 || !next || count_of(next) != ((last + 1) & COUNT_MASK)) {
            /* The first, or it fell behind and lost some: take the newest. The interlock locks on the gap. */
            next = 0;
            for (int k = 0; k < HEADS_KEPT; k++) {
                int64_t v = __atomic_load_n(&kept[k], __ATOMIC_ACQUIRE);
                if (v && (!next || newer(count_of(v), count_of(next)))) next = v;
            }
            if (!next || (last >= 0 && !newer(count_of(next), last))) continue; /* nothing new yet */
        }
        /* It passes on the time and number the machine gave the reading, so that old news stays old. */
        port_tell(interlock, SENSOR == 1 ? P_READING1 : P_READING2, next);
        last = count_of(next);
        heard = now_ms();
    }
}
