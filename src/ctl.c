/* Buttons and test controls: davy-ctl test | start | reset | gas 250 | sensor 1 | bridge 1 | status */
#include "port.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static void send(const char *name, int code, int64_t value)
{
    int peer = port_peer(name);
    for (int i = 0; i < 20 && !port_ready(peer); i++) usleep(50000);
    if (!port_ready(peer)) { fprintf(stderr, "%s is not running\n", name); exit(1); }
    port_tell(peer, code, value);
    usleep(100000);
}

static int status(void)
{
    struct interlock_status i = { 0 };
    struct rig_status r = { 0 };
    int64_t now = now_ms();
    bool alive = shm_peek(INTERLOCK, &i, sizeof i) && now - i.at < STALE_MS;
    if (!shm_peek(RIG, &r, sizeof r) || now - r.at > STALE_MS) { puts("rig=dead"); return 1; }
    printf("state=%s why=%s motor=%d air=%d gas=%d sensor=%d other=%d simple=%d cheat=%d bridge=%d tested=%d who=%d guarded=%d test_left=%d coal=%d trip_ms=%d trips=%d\n",
           alive ? davy_name(i.state) : "DEAD", alive && i.state == TRIP_FAULT ? davy_why(i.fault) : "none",
           r.motor, r.air, r.gas, r.sensor, r.other, r.simple, r.cheat, r.bridge, alive && i.tested,
           alive && i.state == TRIP_FAULT ? i.who : 0, alive && i.guarded, alive ? i.test_left : -1, alive && i.coal, r.trip_ms, r.trips);
    return 0;
}

int main(int argc, char **argv)
{
    const char *what = argc > 1 ? argv[1] : "";
    int64_t n = argc > 2 ? atol(argv[2]) : 0;
    if (!strcmp(what, "status")) return status();
    if (!strcmp(what, "start")) { send(RIG, P_START, 0); send(INTERLOCK, P_START, 0); }
    else if (!strcmp(what, "reset")) send(INTERLOCK, P_RESET, 0);
    else if (!strcmp(what, "test")) send(INTERLOCK, P_TEST, 0);
    else if (!strcmp(what, "gas")) send(RIG, P_GAS, n);
    else if (!strcmp(what, "sensor")) send(RIG, P_SENSOR, n);
    else if (!strcmp(what, "bridge")) send(RIG, P_BRIDGE, n);
    else if (!strcmp(what, "simple-dead")) send(RIG, P_SIMPLE_DEAD, n);
    else { fputs("davy-ctl test | start | reset | gas 0-10000 | sensor 0 ok, 1 bagged, 2 clean air, 3 stuck,"
               " 4 both bagged, 5 both on the floor, 6 both worn out | bridge 0 none, 1 switch, 2 breaker, 3 both | status\n", stderr); return 2; }
    return 0;
}
