/* The power gate. Both breakers stay open unless a fresh permit says otherwise. */
#include "port.h"

int main(void)
{
    port_open(POWER);
    port_only(P_PERMIT, "interlock_t");
    int rig = port_peer(RIG), code;
    int64_t permit = 0, value, next = 0;
    bool allowed = port_allowed(); /* without a policy anyone could send the permit */

    for (;;) {
        int64_t now = now_ms();
        if (now >= next) {
            port_send(rig, P_ORDER, stamp(now, stamp_fresh(permit, now) ? stamp_bits(permit) : 0));
            next = now + TICK_MS;
        }
        if (port_wait(next, &code, &value) && code == P_PERMIT && allowed) permit = value;
    }
}
