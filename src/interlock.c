/* Decides whether the machine may have power. It listens and it sends; it never waits on anyone. */
#include "port.h"
#include <stdio.h>
#include <stdlib.h>

int main(int argc, char **argv)
{
    setvbuf(stdout, NULL, _IOLBF, 0);
    port_open(INTERLOCK);
    port_only(P_READING1, "sensor1_t");
    port_only(P_READING2, "sensor2_t");
    port_only(P_MACHINE, "rig_t");
    port_only(P_START, "panel_t");
    port_only(P_RESET, "official_t");
    port_only(P_TEST, "official_t");
    port_only(P_WRITTEN, "record_t"); /* only the recorder may say that it is still writing */
    int power = port_peer(POWER), code;
    struct interlock_status old = { 0 };
    /* It died half way through writing its state: it may have been running, so assume it was. */
    bool same_boot = shm_peek(INTERLOCK, &old, sizeof old) || old.seq & 1;
    if (!same_boot) old.seq = 0;
    if (old.seq & 1) old.state = RUN;
    /* A reboot empties shared memory, so read the locks back from the file. If they cannot be read, assume the worst. */
    const char *keep = argc > 1 ? argv[1] : NULL;
    struct kept saved = { 0 };
    bool read_back = keep && kept_load(keep, &saved);
    if (!same_boot && keep) {
        old.state = read_back ? saved.state : -1;
        old.locks = read_back ? saved.locks : 0;
        old.fault = saved.fault;
        old.who = saved.who;
        if (!read_back) fprintf(stderr, "interlock: the saved locks in %s are missing or damaged, so an official must look\n", keep);
    }
    struct interlock_status *screen = shm_publish(INTERLOCK, sizeof *screen);
    struct davy d;
    int64_t value, next = 0, written = now_ms();
    davy_recover(&d, written, old.state, old.locks);
    if (old.state != RUN && old.state >= 0) { d.fault = old.fault; d.who = old.who; }
    /* The coal rule holds in this simulated mine, by construction. Connected to anything real, turn it off. */
    const char *coal = getenv("DAVY_COAL");
    d.coal = !(coal && !strcmp(coal, "off"));
    printf("interlock: experimental coal rule %s\n", d.coal ? "on (simulated mine only)" : "off");
    bool start = false, reset = false, test = false;
    printf("interlock: %s\n", davy_name(d.state));
    /* Without a policy nothing checks who sent what. Refuse to start the machine, unless whoever started Davy said
     * this is a demonstration. That stops a forgotten policy, not root: root could set the variable too. */
    bool guarded = port_guarded(), allowed = port_allowed();
    if (!guarded) fprintf(stderr, "interlock: WARNING: no security policy is loaded, so it cannot tell who sent what. %s\n",
                          allowed ? "DAVY_UNGUARDED is set: any root program can order the power on."
                                  : port_release() ? "It will not start the machine: this release build has no demonstration mode."
                                  : "It will not start the machine. Load the policy, or set DAVY_UNGUARDED=1 for a demonstration.");

    for (;;) {
        int64_t now = now_ms();
        if (now >= next) {
            d.recorded = now - written < RECORD_MS;
            enum davy_state was = d.state, s = davy_tick(&d, now, start && allowed, reset, test);
            port_send(power, P_PERMIT, stamp(now, davy_permit(s)));
            if (s != was) printf("interlock: %s -> %s%s%s\n", davy_name(was), davy_name(s),
                                 s == TRIP_FAULT ? " " : "", s == TRIP_FAULT ? davy_why(d.fault) : "");
            bool tested = davy_tested(&d, now);
            struct interlock_status shown = { 0, now, s, d.gas, d.locks, d.fault, d.who, { d.peak[0], d.peak[1] },
                                              { d.took[0], d.took[1] },
                                              tested ? (int)((d.t_test + TEST_LASTS_MS - now) / 1000) : -1, tested, guarded, d.coal };
            snap_write(screen, &shown, sizeof shown);
            /* Save the locks whenever they, or the state, change. If that fails, the machine stops: see davy_tick(). */
            if (keep && (!d.kept || (int)s != saved.state || d.locks != saved.locks || (int)d.fault != saved.fault || d.who != saved.who)) {
                struct kept k = { .seq = saved.seq + 1, .state = s, .locks = d.locks, .fault = d.fault, .who = d.who };
                d.kept = kept_save(keep, &k);
                if (d.kept) saved = k; else perror(keep);
            }
            start = reset = test = false;
            next = now + TICK_MS;
        }
        if (!port_wait(next, &code, &value)) continue;
        if (code == P_START) start = true; /* davy_tick() ignores a button that was not let go */
        if (code == P_RESET) reset = true;
        if (code == P_TEST) test = true;
        if (code == P_WRITTEN && value > written && value <= now_ms()) written = value; /* never from the future */
        if (code == P_READING1 || code == P_READING2 || code == P_MACHINE) {
            int b = stamp_bits(value), who = code == P_READING1 ? SENSOR_1 : code == P_READING2 ? SENSOR_2 : MACHINE;
            davy_hear(&d, who, b & READ_VALUE, b >> READ_COUNT & COUNT_MASK, stamp_time(value, now_ms()));
        }
    }
}
