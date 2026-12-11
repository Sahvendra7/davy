/* One gas sensor's own program. Built twice, with SENSOR 1 and 2, so that neither can speak for the other. */
#include "port.h"

int main(void)
{
    port_open(SENSOR == 1 ? SENSOR1 : SENSOR2);
    port_only(P_HEAD, "rig_t");
    int interlock = port_peer(INTERLOCK), code;
    int64_t value;
    /* It passes on the time and number that the sensor gave the reading, so that old news stays old. */
    for (;;)
        if (port_wait(now_ms() + STALE_MS, &code, &value) && code == P_HEAD)
            port_send(interlock, SENSOR == 1 ? P_READING1 : P_READING2, value);
}
