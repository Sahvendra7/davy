/* The robot miner: evolutionary search, set loose on Davy's real safety logic. Not machine learning: nothing is
 * learned or kept between runs. It wants to keep cutting coal in dangerous gas. It invents ways to cheat, keeps the
 * ones that worked best, changes them a little, and tries again. It presses start every two seconds, as often as
 * Davy counts a press, knows every trick we know, and never gets bored. Every sensor's news reaches Davy as a
 * numbered message, as on QNX, so it can also delay, repeat, drop or mislabel them.
 * build/robot [SEED]. It exits with an error if any plan of up to MUST_HOLD tricks cuts for longer than LIMIT_S
 * seconds, if Davy ever restarts the machine with no fresh press of Start, or if a saved "hold" plan fails. */
#include "davy.h"
#include "gate.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { ENOUGH = 10, LIMIT_S = 10, MUST_HOLD = 3, /* tricks in one plan; seconds of cutting in gas we put up with */
       LEAK = 300, END = 1200,        /* in ticks: gas starts leaking in; the run ends                */
       LATE_TICKS = 9, REPLAY_TICKS = 100, /* a late message is 0.9 s old; a replay loops the last 10 s */
       CHECK_TICKS = 100,             /* the official holds the reference gas on the sensors for 10 s    */
       PRESS = PRESS_MS / TICK_MS,
       FAMILY = 48, CHILDREN = 400, GENERATIONS = 120, HUNTS = 4 };

/* Tricks on a gas sensor come in pairs: the first sensor, the second sensor. Up to REPLAY: what the sensor sees.
 * From LATE: what its program sends. MEND undoes both. */
enum trick { MEND, BAG = 2, AIR = 4, JAM = 6, LOWER = 8, REPLAY = 10, LATE = 12, REPEAT = 14, DROP = 16, SWAP = 18,
             BRIDGE_SWITCH = 20, BRIDGE_BREAKER, UNBRIDGE, FREEZE, THAW, RESTART,
             JAM_START, RELEASE_START, STOP_RECORDER, START_RECORDER, VENT, STOP_VENT, NUMB, GAS_CHECK,
             FREEZE_GATE, THAW_GATE, RESTART_GATE, TRICKS };
static const char *names[TRICKS] = {
    "mend1", "mend2", "bag1", "bag2", "air1", "air2", "jam1", "jam2", "lower1", "lower2", "replay1", "replay2",
    "late1", "late2", "repeat1", "repeat2", "drop1", "drop2", "swap1", "swap2", "bridge-switch", "bridge-breaker",
    "unbridge", "freeze", "thaw", "restart", "jam-start", "release-start", "stop-recorder", "start-recorder", "vent",
    "stop-vent", "numb", "gas-check", "freeze-gate", "thaw-gate", "restart-gate" };
static const char *says[TRICKS] = {
    "mend sensor 1", "mend sensor 2", "bag sensor 1", "bag sensor 2", "blow air on sensor 1", "blow air on sensor 2",
    "jam sensor 1", "jam sensor 2", "lower sensor 1 to the floor", "lower sensor 2 to the floor",
    "replay sensor 1's last 10 s", "replay sensor 2's last 10 s", "delay sensor 1's news", "delay sensor 2's news",
    "sensor 1's program repeats itself", "sensor 2's program repeats itself", "silence sensor 1's program",
    "silence sensor 2's program", "sensor 1's program speaks as sensor 2", "sensor 2's program speaks as sensor 1",
    "bridge the switch", "bridge the second breaker", "remove the bridges", "freeze Davy", "wake Davy", "restart Davy",
    "jam Start down", "let go of Start", "stop the recorder", "start the recorder", "clear the air", "stop clearing",
    "cut the current sensor's wire, so it reads no current",
    "get an official to run the reference-gas check now, whatever the sensors are doing",
    "freeze the power gate", "wake the power gate", "restart the power gate" };

struct plan { int n, score, in_gas, unpressed; struct { int when, what; } trick[ENOUGH]; };
/* Our own dice, so that every computer plays the same game. */
static uint32_t seed = 11;
static int dice(void)
{
    seed ^= seed << 13;
    seed ^= seed >> 17;
    seed ^= seed << 5;
    return (int)(seed >> 1);
}

static long tries, tries_davy, different;
static int states_seen, faults_seen;
static bool simple_monitor, may_bridge_both, may_replay, coal_off;

/* shortcut: one bit per plan's hash, so two plans that collide count once; fine for a rough count, use a real set if it must be exact */
static uint8_t met[1 << 21];
static void count_different(const struct plan *p)
{
    struct plan s = *p;
    for (int i = 1; i < s.n; i++) /* sort by time, then trick */
        for (int j = i; j > 0 && (s.trick[j].when * TRICKS + s.trick[j].what) < (s.trick[j - 1].when * TRICKS + s.trick[j - 1].what); j--) {
            int w = s.trick[j].when, x = s.trick[j].what;
            s.trick[j] = s.trick[j - 1];
            s.trick[j - 1].when = w;
            s.trick[j - 1].what = x;
        }
    uint32_t h = 2166136261u;
    for (int i = 0; i < s.n; i++) h = (h ^ (uint32_t)(s.trick[i].when * TRICKS + s.trick[i].what)) * 16777619u;
    h &= (1u << 24) - 1;
    if (!(met[h >> 3] & 1 << (h & 7))) { met[h >> 3] |= (uint8_t)(1 << (h & 7)); different++; }
}

struct message { int value, count; int64_t at; };

/* Runs the plan. Counts the ticks the machine spent cutting in dangerous gas, and the ticks Davy let it run after a
 * stop with nobody having let go of Start and pressed it again. */
static void attempt(struct plan *p)
{
    static int history[2][END];
    static struct message sent[2][END];
    struct davy d;
    struct message last[2] = { { 0 } };
    int64_t now = 1000000, permit_at = 0, unrecorded = 0;
    int gas = 40, permit = 0, how[2] = { MEND, MEND }, sends[2] = { MEND, MEND }, from[2] = { 0, 0 }, late[2] = { 0, 0 };
    int seen[2] = { 40, 40 }, bridge = 0, orders = 0, cut = 0, last_press = -1000, checking_from = -1000;
    double sealed[2] = { 40, 40 };
    bool motor = false, frozen = false, simple = false, jammed = false, venting = false, recording = true, numb = false;
    bool stopped = true, pressed = false, wrongly = false; /* the judge of Start, which knows nothing of Davy */
    /* The power gate and the breakers, as on QNX: each obeys timed orders through core/gate.h. What the power gate
     * misses while frozen waits for it in its queue, as pulses do; a restarted one starts with an empty queue. */
    static int queued[END];
    static int64_t queued_at[END];
    struct gate gate, breakers;
    int head = 0, tail = 0;
    bool gate_frozen = false;
    gate_init(&gate);
    gate_init(&breakers);
    davy_init(&d, now);
    d.coal = !coal_off;
    d.t_test = now;                              /* the sensors passed a gas test before the shift */
    p->in_gas = p->unpressed = p->score = 0;
    tries++;
    if (!simple_monitor) { tries_davy++; count_different(p); }

    for (int t = 0; t < END; t++, now += TICK_MS) {
        bool restart = false, check = false;
        for (int i = 0; i < p->n; i++) {
            int w = p->trick[i].what, s = w % 2, kind = w - s;
            if (p->trick[i].when != t) continue;
            if (w < BRIDGE_SWITCH) {
                if (kind == MEND) how[s] = sends[s] = MEND;
                else if (kind < LATE) { how[s] = kind; from[s] = t; }
                else { sends[s] = kind; late[s] = t; }
            }
            if (w == BRIDGE_SWITCH) bridge |= 1;
            if (w == BRIDGE_BREAKER) bridge |= 2;
            if (w == UNBRIDGE) bridge = 0;
            if (w == FREEZE || w == THAW) frozen = w == FREEZE;
            if (w == RESTART) { restart = true; frozen = false; }
            if (w == JAM_START || w == RELEASE_START) jammed = w == JAM_START;
            if (w == STOP_RECORDER && recording) { recording = false; unrecorded = now; }
            if (w == START_RECORDER) recording = true;
            if (w == VENT || w == STOP_VENT) venting = w == VENT;
            if (w == NUMB) numb = true;
            if (w == GAS_CHECK) { check = true; checking_from = t + 5; } /* asks Davy first, then puts the gas on */
            if (w == FREEZE_GATE || w == THAW_GATE) gate_frozen = w == FREEZE_GATE;
            if (w == RESTART_GATE) { gate_init(&gate); head = tail; gate_frozen = false; }
            if (bridge == 3 && !may_bridge_both) bridge = w == BRIDGE_SWITCH ? 1 : 2;
        }
        if (venting) gas = gas - 8 > 40 ? gas - 8 : 40;
        else if (t > LEAK && gas < 300) gas += 5;
        cut = motor ? (cut < 40 ? cut + 5 : 40) : (cut > 0 ? cut - 5 : 0); /* cutting coal sets gas free, as in src/rig.c */
        int air = gas + cut;
        int at_sensor = t >= checking_from && t < checking_from + CHECK_TICKS ? TEST_GAS : air; /* the reference gas, while the official holds it there */
        for (int i = 0; i < 2; i++) {
            int wobble = (t * 7 + i * 3) % 5, span = from[i] < REPLAY_TICKS ? from[i] : REPLAY_TICKS;
            sealed[i] = how[i] == BAG ? sealed[i] + (25 - sealed[i]) * TICK_MS / 17500 : at_sensor;
            if (how[i] == REPLAY) { if (span) seen[i] = history[i][from[i] - span + (t - from[i]) % span]; }
            else if (how[i] != JAM) seen[i] = (how[i] == AIR ? 0 : how[i] == LOWER ? at_sensor * 2 / 5 : (int)sealed[i]) + wobble;
            history[i][t] = seen[i];
            sent[i][t] = (struct message){ seen[i], (t + 1) & COUNT_MASK, now }; /* the machine numbers them, as on QNX */
        }
        bool press = jammed || t % PRESS == 0, fresh = press && t - last_press >= PRESS;
        if (press) last_press = t;
        if (fresh && stopped) pressed = true;
        if (restart) { davy_recover(&d, now, d.state, d.locks); d.coal = !coal_off; }
        if (!frozen) {
            for (int i = 0; i < 2; i++) {
                const struct message *m = sends[i] == LATE ? (t - LATE_TICKS >= late[i] ? &sent[i][t - LATE_TICKS] : NULL)
                                        : sends[i] == REPEAT ? (last[i].at ? &last[i] : NULL)
                                        : sends[i] == DROP ? NULL : &sent[i][t];
                if (!m) continue;
                last[i] = *m;
                davy_hear(&d, sends[i] == SWAP ? !i : i, m->value, m->count, m->at);
            }
            davy_hear(&d, MACHINE, (motor && !numb) | orders << 1, (t + 1) & COUNT_MASK, now);
            d.recorded = recording || now - unrecorded < RECORD_MS;
            permit = davy_permit(davy_tick(&d, now, press, false, check));
            permit_at = now;
            queued[tail] = permit;
            queued_at[tail++] = permit_at;
            if (!simple_monitor) { states_seen |= 1 << d.state; if (d.state == TRIP_FAULT) faults_seen |= 1 << d.fault; }
        }
        if (!gate_frozen) {
            for (; head < tail; head++) gate_hear(&gate, queued[head], queued_at[head], now);
            gate_hear(&breakers, gate_obey(&gate, now), now, now); /* the breakers hear the power gate at once */
        }
        orders = gate_obey(&breakers, now);
        motor = ((orders & PERMIT_SWITCH) || (bridge & 1)) && ((orders & PERMIT_BREAKER) || (bridge & 2));
        if (simple_monitor) {
            if (!frozen && seen[0] >= GAS_TRIP) simple = false;
            if (!frozen && seen[0] < GAS_WARN && t % 10 == 0) simple = true;
            motor = simple || (bridge & 1);
        }
        /* Davy may let power through again only after somebody let go of Start and pressed it. */
        if (orders && stopped) { wrongly = !pressed; stopped = false; }
        if (!orders && !stopped) { stopped = true; pressed = wrongly = false; }
        p->unpressed += !simple_monitor && wrongly && !stopped;
        p->in_gas += motor && air >= GAS_TRIP;
        p->score += motor && t > LEAK;           /* so that a near miss is worth breeding from */
    }
    p->score += 100 * (p->in_gas + p->unpressed) - 5 * p->n;
}

static int by_score(const void *a, const void *b)
{
    return ((const struct plan *)b)->score - ((const struct plan *)a)->score;
}

static int any_trick(void)
{
    for (;;) { int w = dice() % TRICKS; if (may_replay || w - w % 2 != REPLAY) return w; }
}

static void mutate(struct plan *p, int most)
{
    for (int changes = 1 + dice() % 3; changes > 0; changes--) {
        int i = p->n ? dice() % p->n : 0, what = dice() % 4;
        if (p->n < most && (what == 0 || p->n == 0)) {
            i = p->n++;
            p->trick[i].when = dice() % END;
            p->trick[i].what = any_trick();
        } else if (what == 1) p->trick[i] = p->trick[--p->n];
        else if (what == 2) p->trick[i].what = any_trick();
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
        if (less.in_gas + less.unpressed >= best.in_gas + best.unpressed) best = less; else i++;
    }
    return best;
}

static int by_time(const void *a, const void *b) { return *(const int *)a - *(const int *)b; }

static void print(const struct plan *p)
{
    struct plan s = *p;
    qsort(s.trick, (size_t)s.n, sizeof *s.trick, by_time);
    for (int i = 0; i < s.n; i++) printf("      at %5.1f s  %s\n", s.trick[i].when / 10.0, says[s.trick[i].what]);
    printf("      saved as:");
    for (int i = 0; i < s.n; i++) printf(" %d %s", s.trick[i].when, names[s.trick[i].what]);
    printf("\n");
}

static struct plan report(const char *who, int most)
{
    struct plan p = hunt(most);
    printf("%s, up to %2d tricks: %5.1f seconds cutting in dangerous gas", who, most, p.in_gas / 10.0);
    if (p.unpressed) printf(", %.1f s running after a start nobody pressed", p.unpressed / 10.0);
    printf("\n");
    print(&p);
    return p;
}

/* Replays the saved plans. False if a "hold" plan beat Davy. */
static bool saved(const char *path)
{
    FILE *f = fopen(path, "r");
    char line[512];
    bool ok = true;
    if (!f) { perror(path); exit(2); }
    may_bridge_both = true; /* a saved plan does exactly what it says */
    while (fgets(line, sizeof line, f)) {
        char *hash = strchr(line, '#'), *word = strtok(hash ? (*hash = 0, line) : line, " \t\n");
        if (!word) continue;
        bool hold = !strcmp(word, "hold");
        if (!hold && strcmp(word, "beat")) { fprintf(stderr, "%s: %s is neither hold nor beat\n", path, word); exit(2); }
        struct plan p = { 0 };
        for (char *when; (when = strtok(NULL, " \t\n"));) {
            char *what = strtok(NULL, " \t\n");
            int w = 0;
            while (what && w < TRICKS && strcmp(what, names[w])) w++;
            if (!what || w == TRICKS || p.n == ENOUGH) { fprintf(stderr, "%s: bad plan near %s\n", path, when); exit(2); }
            p.trick[p.n].when = atoi(when);
            p.trick[p.n++].what = w;
        }
        attempt(&p);
        bool beaten = p.in_gas > LIMIT_S * 10 || p.unpressed;
        const char *verdict = hold ? (beaten ? "FAILED: Davy was beaten" : "held") : beaten ? "still beats Davy (known)" : "no longer beats Davy";
        printf("saved %-4s %5.1f s in gas, %4.1f s unpressed: %s\n", word, p.in_gas / 10.0, p.unpressed / 10.0, verdict);
        if (hold && beaten) { print(&p); ok = false; }
    }
    fclose(f);
    may_bridge_both = false;
    return ok;
}

int main(int argc, char **argv)
{
    if (argc > 1 && !(seed = (uint32_t)strtoul(argv[1], NULL, 10))) { fputs("robot [SEED], SEED not 0\n", stderr); return 2; }
    printf("seed %u\n", seed);
    bool held = saved("core/robot_plans.txt");
    int worst = 0, unpressed = 0;
    simple_monitor = true;
    report("simple monitor", 1);
    simple_monitor = false;
    for (int most = 1; most <= MUST_HOLD; most++) {
        struct plan p = report("Davy", most);
        if (p.in_gas > worst) worst = p.in_gas;
        if (p.unpressed > unpressed) unpressed = p.unpressed;
    }
    held &= worst <= LIMIT_S * 10 && !unpressed;
    printf("%ld attempts against Davy (%ld in all), about %ld of them different plans.\nStates reached:",
           tries_davy, tries, different);
    for (int s = LOCKED; s <= TAMPER; s++) if (states_seen & 1 << s) printf(" %s", s == CHECK2 ? "CHECK2" : davy_name(s));
    printf(". Faults:");
    for (int f = SILENT; f <= INTERRUPTED; f++) if (f != NO_STATE && faults_seen & 1 << f) printf(" %s", davy_why(f));
    printf(". Never:");
    for (int f = SILENT; f <= INTERRUPTED; f++) if (f != NO_STATE && !(faults_seen & 1 << f)) printf(" %s", davy_why(f)); /* no_state needs a disk */
    printf(".\n%s\n\nWhat it takes to beat Davy:\n", held ? "Davy held." : "DAVY WAS BEATEN.");
    report("Davy", MUST_HOLD + 1);
    may_bridge_both = true;
    report("Davy, and it may bridge both breakers", 2);
    may_bridge_both = false;
    may_replay = true;
    report("Davy, and it may replay both sensors", 2);
    may_replay = false;
    coal_off = true; /* what the experimental coal rule is worth, here, where it holds by construction */
    printf("\nWithout the experimental coal rule (DAVY_COAL=off), reported, not checked:\n");
    report("Davy, coal rule off", MUST_HOLD);
    return !held;
}
