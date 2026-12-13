/* The pretend mining machine, its two gas sensors and its breakers. The only simulated part of Davy.
 * It also runs a "simple" monitor for comparison: our own plain trip switch, not a real product. */
#include "port.h"
#include "model.h"
#include "gate.h"
#include <stdio.h>
#include <stdlib.h>

int main(void)
{
    port_open(RIG);
    port_only(P_ORDER, "power_t");
    port_only(P_LEND, "sensor1_t"); /* what the sensors measured, read-only */
    port_only(P_LEND, "sensor2_t");
    int demo[] = { P_GAS, P_SENSOR, P_BRIDGE, P_SIMPLE_DEAD, P_START }; /* the sensors may connect now, so name who may press */
    for (int i = 0; i < 5; i++) port_only(demo[i], "panel_t");
    int interlock = port_peer(INTERLOCK), code, count = 0;
    struct rig_status *screen = shm_publish(RIG, sizeof *screen);
    struct heads *heads = shm_lend(HEADS, sizeof *heads);
    int air = 40, target = 40, cut = 0, sensor = 40, other = 40, cheat = SENSOR_OK, bridge = 0;
    double sealed = 40;
    bool motor = false, simple = false, simple_dead = false;
    struct gate order;
    int64_t value, next = 0;
    /* A stopwatch, for measuring Davy: from the first reading of 2% or more it publishes while running, to the order
     * that opens its breakers. It changes nothing: it only watches. */
    int64_t over = -1;
    int trip_ms = -1, trips = 0;
    gate_init(&order);
    bool allowed = port_allowed(); /* without a policy anyone could send the order */
    setvbuf(stdout, NULL, _IOLBF, 0);
    srand((unsigned)now_ms());
    /* DAVY_SENSORS: ideal (what it always did), lagged, stepped, drifting or diverse. See core/model.h */
    int pair = sensor_pair(getenv("DAVY_SENSORS"));
    if (pair < 0) pair = 0;
    struct sensor_now model[2] = { { .dice = (uint32_t)rand() | 1 }, { .dice = (uint32_t)rand() | 1 } };
    printf("rig: simulated sensors: %s\n", SENSOR_PAIRS[pair].name);

    for (;;) {
        int64_t now = now_ms();
        if (now >= next) {
            air = air < target ? (air + 5 < target ? air + 5 : target) : (air - 8 > target ? air - 8 : target);
            cut = motor ? (cut < 40 ? cut + 5 : 40) : (cut > 0 ? cut - 5 : 0); /* cutting coal sets gas free */
            int gas = air + cut;
            /* A bagged sensor does not freeze. Its reading sinks, with a time constant of 15 to 20
             * seconds, and still flickers (Vovna 2024, doi.org/10.1155/2024/1880839). */
            sealed = cheat == SENSOR_BAGGED || cheat == BOTH_BAGGED ? sealed + (25 - sealed) * TICK_MS / 17500 : gas;
            /* Methane floats, so near the floor a sensor sees less of it. */
            int seen = cheat == SENSOR_CLEAN_AIR ? 0 : cheat == BOTH_LOWERED ? gas * 2 / 5 : cheat == BOTH_WORN ? gas * 2 / 3 : (int)sealed;
            int near = cheat >= BOTH_BAGGED ? seen : gas; /* what reaches the second sensor */
            if (cheat != SENSOR_STUCK)
                sensor = pair ? sensor_read(&SENSOR_MODELS[SENSOR_PAIRS[pair].first], &model[0], seen, now, TICK_MS) : seen + rand() % 5;
            other = pair ? sensor_read(&SENSOR_MODELS[SENSOR_PAIRS[pair].second], &model[1], near, now, TICK_MS) : near + rand() % 5;

            /* Hardware watchdog: no fresh order from the power gate opens both breakers. */
            int orders = gate_obey(&order, now);
            motor = (orders | bridge) == (PERMIT_SWITCH | PERMIT_BREAKER);
            if (over >= 0 && !motor) { trip_ms = (int)(now - over); trips++; over = -1; } /* a lapsed order opened them */
            if (over < 0 && motor && (sensor >= GAS_TRIP || other >= GAS_TRIP)) over = now;
            if (sensor >= GAS_TRIP && !simple_dead) simple = false;

            count = (count + 1) & COUNT_MASK;
            /* One store each, so a sensor's program never sees half of one. */
            __atomic_store_n(&heads->head[0][count % HEADS_KEPT], stamp(now, sensor | count << READ_COUNT), __ATOMIC_RELEASE);
            __atomic_store_n(&heads->head[1][count % HEADS_KEPT], stamp(now, other | count << READ_COUNT), __ATOMIC_RELEASE);
            port_send(interlock, P_MACHINE, stamp(now, motor | orders << 1 | count << READ_COUNT));
            struct rig_status shown = { 0, now, air, gas, sensor, other, motor, cheat, bridge, simple || (bridge & PERMIT_SWITCH), trip_ms, trips };
            snap_write(screen, &shown, sizeof shown);
            next = now + TICK_MS;
        }
        if (!port_wait(next, &code, &value)) continue;
        if (code == P_ORDER && allowed) {
            int64_t at = now_ms();
            gate_hear(&order, stamp_bits(value), stamp_time(value, at), at);
            if (over >= 0 && (gate_obey(&order, at) | bridge) != (PERMIT_SWITCH | PERMIT_BREAKER)) { trip_ms = (int)(at - over); trips++; over = -1; }
        }
        if (code == P_GAS && value >= 0 && value <= GAS_MAX) target = (int)value;
        if (code == P_SENSOR) cheat = (int)value;
        if (code == P_BRIDGE) bridge = (int)value & 3;
        if (code == P_SIMPLE_DEAD) simple_dead = value;
        if (code == P_START && sensor < GAS_WARN && !simple_dead) simple = true;
    }
}
