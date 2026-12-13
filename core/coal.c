/* What the experimental coal rule, and the sensors' own behaviour, cost an honest crew. No cheating here: a machine
 * starts, cuts for eight minutes, then gas leaks in. It counts how often Davy locks the machine with nothing wrong,
 * and how long after the gas really reached 2% the power went off. Sites and sensors are simulated (core/model.h).
 * build/coal [SEED]: every run is replayed by its seed. */
#include "davy.h"
#include "model.h"
#include <stdio.h>
#include <stdlib.h>

enum { RUNS = 10, LEAK = 4800, END = 6600 }; /* in ticks: the leak starts at 8 minutes; the run ends at 11 */

/* How much gas the cutting frees at the sensors, and how long it takes to get there. Simulated, not measured:
 * NIOSH IC 9502 puts transport delays at 0 to 2 minutes, and Dziurzynski 2021 saw 0.4% more while cutting at one site. */
static const struct { const char *name; int rise, delay_ms; } SITES[] = {
    { "this simulated mine", 40, 0 }, { "low emission", 10, 0 }, { "sensor 1 min downwind", 40, 60000 },
    { "low and 2 min away", 10, 120000 } };

struct result { int false_locks, faults[NO_STATE + 1], by_gas, by_fault, late_ms[RUNS]; };

static void shift(int pair, int site, bool coal, uint32_t seed, struct result *r, int run)
{
    struct davy d;
    struct sensor_now s[2] = { { .dice = seed }, { .dice = seed * 2654435761u + 1 } };
    int64_t now = 1000000, on_since = -1, crossed = -1;
    int base = 40, cut = 0, permit = 0;
    davy_init(&d, now);
    d.coal = coal;
    d.t_test = now;
    r->late_ms[run] = -1;
    for (int t = 0; t < END; t++, now += TICK_MS) {
        bool motor = permit == (PERMIT_SWITCH | PERMIT_BREAKER);
        if (motor && on_since < 0) on_since = now;
        if (!motor) on_since = -1;
        bool freeing = on_since >= 0 && now - on_since >= SITES[site].delay_ms;
        cut = freeing ? (cut + 5 < SITES[site].rise ? cut + 5 : SITES[site].rise) : (cut > 0 ? cut - 5 : 0);
        if (t >= LEAK && base < 300) base += 1;
        int truth = base + cut;
        if (truth >= GAS_TRIP && crossed < 0) crossed = now;
        int a = sensor_read(&SENSOR_MODELS[SENSOR_PAIRS[pair].first], &s[0], truth, now, TICK_MS);
        int b = sensor_read(&SENSOR_MODELS[SENSOR_PAIRS[pair].second], &s[1], truth, now, TICK_MS);
        davy_reading(&d, a, b, motor, permit, now);
        enum davy_state was = d.state, st = davy_tick(&d, now, t % 20 == 0 && t > 0 && t < LEAK, false, false);
        permit = davy_permit(st);
        if (!(st >= TRIP_GAS && was < TRIP_GAS)) continue;
        if (t < LEAK) { r->false_locks++; r->faults[st == TRIP_FAULT ? d.fault : NO_FAULT]++; return; } /* nothing was wrong */
        /* The leak stopped it: by the gas limit, or by another rule (two sensors that see it at different speeds
         * disagree). Timed from when the gas really reached 2%; flicker can trip it a little before. */
        if (st == TRIP_FAULT) r->by_fault++; else r->by_gas++;
        r->late_ms[run] = (int)(now - (crossed < 0 ? now : crossed));
        return;
    }
}

static int by_value(const void *a, const void *b) { return *(const int *)a - *(const int *)b; }

int main(int argc, char **argv)
{
    bool bad = false;
    uint32_t seed = argc > 1 ? (uint32_t)strtoul(argv[1], NULL, 10) : 1;
    if (!seed) { fputs("coal [SEED], SEED not 0\n", stderr); return 2; }
    printf("seed %u, %d shifts each: start, cut 8 min, then gas leaks in. False locks: Davy locked with nothing wrong.\n", seed, RUNS);
    printf("%-9s %-22s %-5s %12s  %-20s %s\n", "sensors", "site", "coal", "false locks", "why", "the leak: stopped by, then how long after the gas reached 2% (median, worst)");
    for (int pair = 0; pair < SENSOR_PAIR_COUNT; pair++)
        for (int site = 0; site < 4; site++)
            for (int coal = 1; coal >= 0; coal--) {
                struct result r = { 0 };
                for (int run = 0; run < RUNS; run++) shift(pair, site, coal, seed + (uint32_t)run * 7919u, &r, run);
                bad |= pair == 0 && site == 0 && r.false_locks; /* the one place the rule must hold: the mine it was made for */
                char why[64] = "";
                for (int f = 1; f <= NO_STATE; f++)
                    if (r.faults[f]) snprintf(why + strlen(why), sizeof why - strlen(why), "%s%s %d", *why ? ", " : "", davy_why(f), r.faults[f]);
                int late[RUNS], n = 0;
                for (int i = 0; i < RUNS; i++) if (r.late_ms[i] >= 0) late[n++] = r.late_ms[i];
                qsort(late, (size_t)n, sizeof *late, by_value);
                printf("%-9s %-22s %-5s %6d of %2d  %-20s ", SENSOR_PAIRS[pair].name, SITES[site].name, coal ? "on" : "off",
                       r.false_locks, RUNS, why);
                if (n) printf("gas %d, other rule %d: %.1f s, %.1f s\n", r.by_gas, r.by_fault, late[n / 2] / 1000.0, late[n - 1] / 1000.0);
                else printf("not reached: every shift was locked first\n");
            }
    if (bad) puts("FAILED: honest shifts locked in the simulated mine itself");
    return bad;
}
