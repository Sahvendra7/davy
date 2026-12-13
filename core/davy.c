#include "davy.h"
#include <stdlib.h>
#include <string.h>

void davy_init(struct davy *d, int64_t now)
{
    *d = (struct davy){ .t_read = now, .t_state = now, .t_moved = { now, now }, .t_pressed = now, .recorded = true, .kept = true, .coal = true,
                        .t_live = -1, .t_proof = -1, .t_differ = -1, .t_blind = -1, .t_idle = -1, .t_on = -1, .t_stop = -1, .t_test = -1,
                        .heard = { { .at = -1 }, { .at = -1 }, { .at = -1 } } };
}

/* Which program alone has gone quiet: 1, 2 or 3. If it is more than one, 0: blame nobody. */
static int quiet(const struct davy *d)
{
    int64_t newest = -1;
    int who = 0, many = 0;
    for (int i = 0; i < SOURCES; i++) if (d->heard[i].at > newest) newest = d->heard[i].at;
    for (int i = 0; i < SOURCES; i++) if (d->heard[i].at + STALE_MS / 2 < newest) { who = i + 1; many++; }
    return many == 1 ? who : 0;
}

static void lock(struct davy *d, enum davy_state s, enum davy_fault why)
{
    if (s == TRIP_FAULT && !(d->locks & 1 << s)) {
        d->fault = why;
        d->who = why == SILENT ? quiet(d) : 0;
    }
    d->locks |= 1 << s;
    d->t_test = -1; /* whatever happened may have harmed a sensor: test them again */
}

void davy_recover(struct davy *d, int64_t now, int was, int locks)
{
    davy_init(d, now);
    /* Killing it must not clear a lock. And if it died with the machine running, somebody may have killed it. */
    d->locks = locks;
    if (was == RUN) lock(d, TRIP_FAULT, KILLED);
    if (was < 0) lock(d, TRIP_FAULT, NO_STATE); /* the saved locks are missing or unreadable: assume the worst */
}

static bool checking(const struct davy *d) { return d->state == CHECK || d->state == CHECK2; }

static int64_t since(bool seen, int64_t began, int64_t at)
{
    return !seen ? -1 : began < 0 ? at : began;
}

/* Measured between readings, so a stalled sensor never counts as evidence. */
static bool lasted(const struct davy *d, int64_t began, int ms) { return began >= 0 && d->t_read - began >= ms; }

/* A covered sensor does not freeze: its reading falls and falls (Vovna 2024, doi.org/10.1155/2024/1880839). */
static bool falling(struct davy *d)
{
    for (int i = 0; i < 2; i++) d->sum[i] += d->seen[i];
    if (++d->count < FALL_WINDOW) return false;
    bool yes = false;
    for (int i = 0; i < 2; i++) {
        d->falls[i] = d->last[i] - d->sum[i] > FALL_WINDOW * FALL ? d->falls[i] + 1 : 0;
        yes |= d->falls[i] >= FALL_WINDOWS;
        d->last[i] = d->sum[i];
        d->sum[i] = 0;
    }
    d->count = 0;
    return yes;
}

/* A worn-out or blocked sensor still moves, and may agree with the other one. Only a known gas finds it out. */
static void gas_test(struct davy *d, int i, int gas, int64_t at)
{
    if (gas > d->peak[i]) d->peak[i] = gas;
    /* Timed from when the gas reaches it, so a slow official does not look like a slow sensor. */
    if (gas >= d->idle[i] + TEST_GAS / 10 && d->t_rise[i] < 0) d->t_rise[i] = at;
    if (gas >= TEST_PASS && d->took[i] < 0 && at - d->t_rise[i] <= RESPOND_MS) d->took[i] = (int)(at - d->t_rise[i]);
}

void davy_reading(struct davy *d, int gas, int other, bool motor, int closed, int64_t at)
{
    if (at < d->t_read) return;
    int now[2] = { gas, other };
    bool blind = false;
    if (at - d->t_read > STALE_MS) lock(d, TRIP_FAULT, SILENT); /* nobody knows what happened in between */
    d->t_read = at;
    if (d->state == RUN && motor && d->t_on < 0) d->t_on = at;
    /* Running, and something other than Davy opened a breaker: a frozen, starved or restarted power gate, say. When it
     * comes back it must not bring the power back with it, so lock, for an official and a new start check. */
    if (d->state == RUN && d->t_on >= 0 && closed != davy_permit(RUN)) lock(d, TRIP_FAULT, INTERRUPTED);
    for (int i = 0; i < 2; i++) {
        if (now[i] != d->seen[i]) d->t_moved[i] = at;
        if (now[i] < GAS_CLEAN) lock(d, TRIP_FAULT, BLIND); /* first, so that a sensor this low is called covered */
        if (d->state == TEST) gas_test(d, i, now[i], at);
        else if (now[i] < d->seen[i] - GAS_CLIFF || now[i] * 100 < d->seen[i] * CLIFF_SHARE) lock(d, TRIP_FAULT, FELL);
        if (d->state != RUN && d->state != TEST) d->idle[i] = now[i];
        /* In this simulated mine, cutting always sets gas free at both sensors within COAL_MS. A real seam may not:
         * see COAL_RISE. Here, a sensor that does not notice is taken to be covered. */
        else if (d->coal && d->t_on >= 0 && at - d->t_on > COAL_MS) blind |= now[i] < d->idle[i] + COAL_RISE;
        d->seen[i] = now[i];
    }
    if (d->state == RUN && falling(d)) lock(d, TRIP_FAULT, FELL);
    /* Broken gas sensors read low, hardly ever high. So believe the bad news. */
    d->gas = gas > other ? gas : other;
    if (d->gas >= GAS_HIGH) lock(d, TRIP_HIGH, NO_FAULT);
    d->t_blind = since(blind, d->t_blind, at);
    d->t_differ = since(abs(gas - other) > GAS_DIFFER && d->state != TEST, d->t_differ, at);
    /* Current measured before Davy stopped the machine is old news caught up after a freeze, not tampering. */
    d->t_live = since(motor && d->state != RUN && at > d->t_stop, d->t_live, at);
    d->t_idle = since(d->state == RUN && !motor, d->t_idle, at);
    d->t_proof = since(checking(d) && closed == davy_permit(d->state) && !motor, d->t_proof, at);
}

/* Only as new as the oldest of the three, so that none of them can go quiet behind the others. */
void davy_hear(struct davy *d, int who, int value, int count, int64_t at)
{
    if (d->heard[who].at >= 0 && count != ((d->heard[who].count + 1) & COUNT_MASK)) {
        bool first = !(d->locks & 1 << TRIP_FAULT);
        lock(d, TRIP_FAULT, OUT_OF_STEP); /* sent twice, lost, or somebody else's */
        if (first) d->who = who + 1;
    }
    if (who != MACHINE && value >= GAS_HIGH) lock(d, TRIP_HIGH, NO_FAULT); /* it may be gone before the others report */
    d->heard[who].at = at;
    /* The gas limit waits for nobody, and the next message must not hide this one. */
    if (who != MACHINE && value >= GAS_TRIP && value > d->gas) d->gas = value;
    if (who == MACHINE || !d->heard[who].fresh || value > d->heard[who].value) d->heard[who].value = value;
    d->heard[who].count = count;
    d->heard[who].fresh = true;
    for (int i = 0; i < SOURCES; i++) {
        if (!d->heard[i].fresh) return;
        if (d->heard[i].at < at) at = d->heard[i].at;
    }
    for (int i = 0; i < SOURCES; i++) d->heard[i].fresh = false;
    int machine = d->heard[MACHINE].value;
    davy_reading(d, d->heard[SENSOR_1].value, d->heard[SENSOR_2].value, machine & 1, machine >> 1, at);
}

static enum davy_fault fault(const struct davy *d, int64_t now)
{
    int64_t age = now - d->t_read;
    for (int i = 0; i < SOURCES; i++) if (d->heard[i].at > now) return SILENT;
    if (age < 0 || age > STALE_MS || d->seen[0] < 0 || d->seen[1] < 0) return SILENT;
    if (now - d->t_moved[0] > FLAT_MS || now - d->t_moved[1] > FLAT_MS) return STUCK;
    if (lasted(d, d->t_differ, DIFFER_MS)) return DIFFER;
    /* Power, but no current: the current sensor is dead, so it cannot have proved that the breakers open. */
    if (lasted(d, d->t_idle, CHECK_MS)) return NO_PROOF;
    if (lasted(d, d->t_blind, BLIND_MS)) return BLIND;
    if (checking(d) && now - d->t_state > CHECK_MS) return NO_PROOF;
    if (d->state == TEST && now - d->t_state > TEST_MS) return FAILED_TEST;
    return !d->recorded ? NO_RECORD : !d->kept ? NO_STATE : NO_FAULT;
}

bool davy_tested(const struct davy *d, int64_t now)
{
    return d->t_test >= 0 && now - d->t_test <= TEST_LASTS_MS;
}

static enum davy_state next(struct davy *d, int64_t now, bool start, bool reset, bool test)
{
    enum davy_fault f = fault(d, now);
    if (f) lock(d, TRIP_FAULT, f);
    if (lasted(d, d->t_live, LIVE_MS)) lock(d, TAMPER, NO_FAULT);

    for (enum davy_state s = TAMPER; s >= TRIP_FAULT; s--) {
        if (!(d->locks & 1 << s)) continue;
        if (!reset || d->state != s) return s;
        d->locks &= ~(1 << s);
        return LOCKED;
    }
    if (d->state == TEST) {
        /* Over once both have passed and the gas is off them, so that its going does not look like cheating. */
        if (d->took[0] < 0 || d->took[1] < 0 || d->gas >= GAS_WARN) return TEST;
        if (d->peak[0] > TEST_TOP || d->peak[1] > TEST_TOP) { lock(d, TRIP_FAULT, FAILED_TEST); return TRIP_FAULT; }
        d->t_test = now;
        return LOCKED;
    }
    if (d->gas >= GAS_TRIP) return TRIP_GAS;
    /* The last gas test is too old: stop, until an official tests the sensors again and somebody presses Start.
     * Not a lock: nothing went wrong, so the crew need no reset, only a test. */
    if ((checking(d) || d->state == RUN) && !davy_tested(d, now)) return LOCKED;
    if (checking(d)) {
        if (!lasted(d, d->t_proof, PROOF_MS)) return d->state;
        return d->state == CHECK ? CHECK2 : d->gas < GAS_WARN ? RUN : LOCKED;
    }
    if (d->state == RUN) return RUN;
    if (d->gas >= GAS_WARN) return d->state;
    return test ? TEST : start && davy_tested(d, now) ? CHECK : d->state;
}

enum davy_state davy_tick(struct davy *d, int64_t now, bool start, bool reset, bool test)
{
    /* A jammed button keeps pressing. It must not restart the machine by itself when the gas clears. */
    if (start) { start = now - d->t_pressed >= PRESS_MS; d->t_pressed = now; }
    enum davy_state s = next(d, now, start, reset, test);
    if (s != d->state) {
        if (d->state == RUN) d->t_stop = now;
        d->state = s;
        d->t_state = now;
        d->t_live = d->t_proof = d->t_blind = d->t_idle = d->t_on = -1;
        d->count = 0;
        memset(d->sum, 0, sizeof d->sum);
        memset(d->last, 0, sizeof d->last);
        memset(d->falls, 0, sizeof d->falls);
        if (s == TEST) {
            d->t_test = d->t_rise[0] = d->t_rise[1] = d->took[0] = d->took[1] = -1;
            d->peak[0] = d->peak[1] = 0;
        }
    }
    return s;
}

/* The start check closes one breaker, then the other, to prove that each of them alone can stop the machine. */
int davy_permit(enum davy_state s)
{
    return s == RUN ? PERMIT_SWITCH | PERMIT_BREAKER : s == CHECK ? PERMIT_BREAKER : s == CHECK2 ? PERMIT_SWITCH : 0;
}

const char *davy_name(int state)
{
    static const char *names[] = { "LOCKED", "CHECK", "CHECK", "TEST", "RUN", "TRIP_GAS", "TRIP_FAULT", "TRIP_HIGH", "TAMPER" };
    return state >= LOCKED && state <= TAMPER ? names[state] : "?";
}

const char *davy_why(int fault)
{
    static const char *names[] = { "none", "silent", "stuck", "differ", "blind", "fell", "no_proof", "no_record",
                                   "killed", "failed_test", "out_of_step", "no_state", "interrupted" };
    return fault >= NO_FAULT && fault <= INTERRUPTED ? names[fault] : "?";
}
