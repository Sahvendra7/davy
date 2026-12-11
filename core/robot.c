/* The robot miner: evolution, set loose on Davy's real safety logic. It wants to keep cutting coal in dangerous
 * gas. It invents ways to cheat, keeps the ones that worked best, changes them a little, and tries again.
 * It presses start every two seconds, as often as Davy counts a press, knows every trick we know, and never gets bored.
 * It exits with an error if any plan of up to MUST_HOLD tricks cuts for longer than LIMIT_S seconds. */
#include "davy.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { ENOUGH = 10, LIMIT_S = 10, MUST_HOLD = 3, /* tricks in one plan; seconds of cutting in gas we put up with */
       LEAK = 300, END = 1200,        /* in ticks: gas starts leaking in; the run ends                */
       FAMILY = 48, CHILDREN = 400, GENERATIONS = 120, HUNTS = 4 };

/* Tricks on a gas sensor come in pairs: the first sensor, the second sensor. */
enum trick { MEND, BAG = 2, AIR = 4, JAM = 6, LOWER = 8, BRIDGE_SWITCH = 10, BRIDGE_BREAKER, UNBRIDGE, FREEZE, THAW,
             RESTART, TRICKS };
static const char *names[TRICKS] = {
    "mend sensor 1", "mend sensor 2", "bag sensor 1", "bag sensor 2", "blow air on sensor 1", "blow air on sensor 2",
    "jam sensor 1", "jam sensor 2", "lower sensor 1 to the floor", "lower sensor 2 to the floor",
    "bridge the switch", "bridge the second breaker", "remove the bridges", "freeze Davy", "wake Davy", "restart Davy" };

struct plan { int n, score, in_gas; struct { int when, what; } trick[ENOUGH]; };
/* Our own dice, so that every computer plays the same game. */
static uint32_t seed = 11;
static int dice(void)
{
    seed ^= seed << 13;
    seed ^= seed >> 17;
    seed ^= seed << 5;
    return (int)(seed >> 1);
}

static long tries;
static bool simple_monitor, may_bridge_both;

/* Runs the plan. Returns how many ticks the machine spent cutting in dangerous gas. */
static void attempt(struct plan *p)
{
    struct davy d;
    int64_t now = 1000000, permit_at = 0;
    int gas = 40, permit = 0, how[2] = { MEND, MEND }, seen[2] = { 40, 40 }, bridge = 0, orders = 0;
    double sealed[2] = { 40, 40 };
    bool motor = false, frozen = false, simple = false;
    davy_init(&d, now);
    d.t_test = now;                              /* the sensors passed a gas test before the shift */
    p->in_gas = 0;
    p->score = 0;
    tries++;

    for (int t = 0; t < END; t++, now += TICK_MS) {
        bool restart = false;
        for (int i = 0; i < p->n; i++) {
            int w = p->trick[i].what;
            if (p->trick[i].when != t) continue;
            if (w < BRIDGE_SWITCH) how[w % 2] = w - w % 2;
            if (w == BRIDGE_SWITCH) bridge |= 1;
            if (w == BRIDGE_BREAKER) bridge |= 2;
            if (w == UNBRIDGE) bridge = 0;
            if (w == FREEZE || w == THAW) frozen = w == FREEZE;
            if (w == RESTART) { restart = true; frozen = false; }
            if (bridge == 3 && !may_bridge_both) bridge = w == BRIDGE_SWITCH ? 1 : 2;
        }
        if (t > LEAK && gas < 300) gas += 5;
        int air = gas + (motor ? 40 : 0);        /* cutting coal sets gas free */
        for (int i = 0; i < 2; i++) {
            int wobble = (t * 7 + i * 3) % 5;
            sealed[i] = how[i] == BAG ? sealed[i] + (25 - sealed[i]) * TICK_MS / 17500 : air;
            if (how[i] != JAM) seen[i] = (how[i] == AIR ? 0 : how[i] == LOWER ? air * 2 / 5 : (int)sealed[i]) + wobble;
        }
        if (restart) davy_recover(&d, now, d.state, d.locks);
        if (!frozen) {
            davy_reading(&d, seen[0], seen[1], motor, orders, now);
            permit = davy_permit(davy_tick(&d, now, t % (PRESS_MS / TICK_MS) == 0, false, false));
            permit_at = now;
        }
        orders = now - permit_at <= STALE_MS ? permit : 0;
        motor = ((orders & PERMIT_SWITCH) || (bridge & 1)) && ((orders & PERMIT_BREAKER) || (bridge & 2));
        if (simple_monitor) {
            if (!frozen && seen[0] >= GAS_TRIP) simple = false;
            if (!frozen && seen[0] < GAS_WARN && t % 10 == 0) simple = true;
            motor = simple || (bridge & 1);
        }
        p->in_gas += motor && air >= GAS_TRIP;
        p->score += motor && t > LEAK;           /* so that a near miss is worth breeding from */
    }
    p->score += 100 * p->in_gas - 5 * p->n;
}

static int by_score(const void *a, const void *b)
{
    return ((const struct plan *)b)->score - ((const struct plan *)a)->score;
}

static void mutate(struct plan *p, int most)
{
    for (int changes = 1 + dice() % 3; changes > 0; changes--) {
        int i = p->n ? dice() % p->n : 0, what = dice() % 4;
        if (p->n < most && (what == 0 || p->n == 0)) {
            i = p->n++;
            p->trick[i].when = dice() % END;
            p->trick[i].what = dice() % TRICKS;
        } else if (what == 1) p->trick[i] = p->trick[--p->n];
        else if (what == 2) p->trick[i].what = dice() % TRICKS;
        else p->trick[i].when = (p->trick[i].when + dice() % 101 - 50 + END) % END;
    }
}

static struct plan hunt(int most)
{
    static struct plan all[FAMILY + CHILDREN];
    struct plan best = { .score = -1 };
    for (int h = 0; h < HUNTS; h++) {
        memset(all, 0, sizeof all);
        for (int g = 0; g < GENERATIONS; g++) {
            for (int c = FAMILY; c < FAMILY + CHILDREN; c++) {
                all[c] = all[dice() % FAMILY];
                mutate(&all[c], most);
                attempt(&all[c]);
            }
            qsort(all, FAMILY + CHILDREN, sizeof *all, by_score);
        }
        if (all[0].score > best.score) best = all[0];
    }
    /* throw out the tricks it did not need */
    for (int i = 0; i < best.n;) {
        struct plan less = best;
        for (int j = i; j < less.n - 1; j++) less.trick[j] = less.trick[j + 1];
        less.n--;
        attempt(&less);
        if (less.in_gas >= best.in_gas) best = less; else i++;
    }
    return best;
}

static int by_time(const void *a, const void *b) { return *(const int *)a - *(const int *)b; }

static int report(const char *who, int most)
{
    struct plan p = hunt(most);
    printf("%s, up to %2d tricks: %5.1f seconds cutting in dangerous gas\n", who, most, p.in_gas / 10.0);
    qsort(p.trick, (size_t)p.n, sizeof *p.trick, by_time);
    for (int i = 0; i < p.n; i++) printf("      at %5.1f s  %s\n", p.trick[i].when / 10.0, names[p.trick[i].what]);
    return p.in_gas;
}

int main(void)
{
    int worst = 0;
    simple_monitor = true;
    report("simple monitor", 1);
    simple_monitor = false;
    for (int most = 1; most <= MUST_HOLD; most++) {
        int s = report("Davy", most);
        if (s > worst) worst = s;
    }
    bool held = worst <= LIMIT_S * 10;
    printf("%ld attempts. %s\n\nWhat it takes to beat Davy:\n", tries, held ? "Davy held." : "DAVY WAS BEATEN.");
    report("Davy", MUST_HOLD + 1);
    may_bridge_both = true;
    report("Davy, and it may bridge both breakers", 2);
    return !held;
}
