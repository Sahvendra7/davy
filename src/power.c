/* The power gate. Both breakers stay open unless a fresh permit says otherwise. */
#include "port.h"
#include "gate.h"

int main(void)
{
    port_open(POWER);
    port_only(P_PERMIT, "interlock_t");
    int rig = port_peer(RIG), code;
    struct gate permit;
    int64_t value, next = 0;
    gate_init(&permit);
    bool allowed = port_allowed(); /* without a policy anyone could send the permit */

    for (;;) {
        int64_t now = now_ms();
        if (now >= next) {
            port_send(rig, P_ORDER, stamp(now, gate_obey(&permit, now)));
            next = now + TICK_MS;
        }
        if (port_wait(next, &code, &value) && code == P_PERMIT && allowed) {
            int64_t at = now_ms();
            gate_hear(&permit, stamp_bits(value), stamp_time(value, at), at);
        }
    }
}
