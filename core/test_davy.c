/* Runs the logic against a pretend machine. "--trace" prints random runs for web/parity.mjs. */
#include "davy.h"
#include "port.h" /* only its stamps, which need no operating system */
#include <pthread.h>
#include "chain.h"
#include "gate.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int failures;
#define OK(x) ((x) ? (void)0 : (void)(failures++, printf("FAIL line %d: %s\n", __LINE__, #x)))

static struct davy d;
static int64_t now;
static int gas, skew, air;       /* skew: how far the first sensor reads below the truth */
static int cutting, share;       /* gas that cutting coal sets free, and the percentage of it all the sensors see */
static bool stuck, stuck2, bag, deaf, deaf2, bridge, bridge2, unplugged, breaker_stuck, switch_stuck, sudden;
static bool press_test;
static bool numb;                /* the current sensor is dead, and says the motor never runs */
static bool cut_off;             /* something other than Davy opened both breakers: a frozen power gate, say */

static int closed(void)
{
    return cut_off ? 0 : davy_permit(d.state) & ~(breaker_stuck ? PERMIT_BREAKER : 0) & ~(switch_stuck ? PERMIT_SWITCH : 0);
}

static bool motor(void)
{
    return ((closed() & PERMIT_SWITCH) || bridge) && ((closed() & PERMIT_BREAKER) || bridge2);
}

/* Air clears by 20 at a time, at most, unless a test says otherwise. */
static void blow(void)
{
    int target = gas + (motor() ? cutting : 0);
    air = sudden || air - target < 20 ? target : air - 20;
}

static enum davy_state go(int ms, bool start, bool reset)
{
    static int wobble, seen, other;
    for (int t = 0; t < ms; t += TICK_MS) {
        now += TICK_MS;
        wobble ^= 1;
        blow();
        if (!bag && !stuck) seen = (deaf ? gas : air) * share / 100 - skew + wobble;
        if (!bag && !stuck2) other = (deaf2 ? gas : air) * share / 100 + wobble;
        if (!unplugged) davy_reading(&d, seen, other, motor() && !numb, closed(), now);
        davy_tick(&d, now, start && t == 0, reset && t == 0, press_test);
        press_test = false;
    }
    return d.state;
}

/* An official asks for a test, puts a known gas on both sensors, and takes it off again. */
static void gas_test(int strength)
{
    press_test = true;
    go(100, false, false);
    gas = strength;
    go(3000, false, false);
    gas = 40;
    go(3000, false, false);
}

/* The same, with a gas that takes this long to reach full strength. */
static void slow_test(int ms)
{
    press_test = true;
    go(100, false, false);
    for (int t = 0; t < ms; t += TICK_MS) { gas = 40 + (TEST_GAS - 40) * t / ms; go(TICK_MS, false, false); }
    gas = 40;
    go(3000, false, false);
}

static void fresh(void)
{
    now += 100000;
    gas = air = 40;
    skew = 0;
    cutting = 40;
    share = 100;
    stuck = stuck2 = bag = deaf = deaf2 = bridge = bridge2 = unplugged = breaker_stuck = switch_stuck = sudden = numb = cut_off = false;
    davy_init(&d, now);
    go(300, false, false);
    gas_test(TEST_GAS);
}

static void running(void)
{
    fresh();
    OK(go(2000, true, false) == RUN && motor());
}

/* Nothing but a reset gets it out of this. */
static void locked(enum davy_state s, enum davy_fault f)
{
    OK(d.state == s && !motor());
    OK(s != TRIP_FAULT || d.fault == f);
    gas = 40;
    skew = 0;
    share = 100;
    stuck = stuck2 = bag = deaf = deaf2 = bridge = bridge2 = unplugged = breaker_stuck = switch_stuck = numb = cut_off = false;
    d.recorded = d.kept = true;
    OK(go(4000, true, false) == s);
    if (s == TRIP_FAULT && d.state == s && go(200, false, true) == s) go(200, false, true); /* the cliff back down */
    else if (s != TRIP_FAULT) go(200, false, true);
    OK(go(3000, true, false) == LOCKED && !motor());                /* whatever it was, test the sensors again */
    gas_test(TEST_GAS);
    OK(go(3000, true, false) == RUN && motor());
}

static void failed_test(void)
{
    OK(!davy_tested(&d, now));
    go(TEST_MS, true, false);
    locked(TRIP_FAULT, FAILED_TEST);
}

static void test_gas(void)
{
    fresh(); davy_init(&d, now); go(300, false, false);
    OK(!davy_tested(&d, now) && go(3000, true, false) == LOCKED);   /* never tested, so it will not start */
    gas_test(TEST_GAS); OK(d.state == LOCKED && davy_tested(&d, now)); OK(go(2000, true, false) == RUN && motor());

    /* A worn-out sensor still moves, and agrees with another one just as worn. Only a known gas finds it. */
    fresh(); share = 67; gas_test(TEST_GAS); failed_test();
    fresh(); gas_test(TEST_PASS); OK(davy_tested(&d, now));
    fresh(); davy_init(&d, now); go(300, false, false); gas_test(TEST_PASS - 2); failed_test();
    fresh(); skew = 10; gas_test(TEST_PASS + 5); failed_test();     /* one bad one is enough */
    fresh(); skew = -10; gas_test(TEST_PASS - 5); failed_test();    /* whichever it is */

    /* Reading far too much is wrong too. Or the bottle is too strong, which would hide a worn one. */
    fresh(); gas_test(400); failed_test();
    fresh(); gas_test(TEST_TOP - 1); OK(davy_tested(&d, now));      /* the flicker adds one */
    fresh(); gas_test(TEST_TOP); failed_test();
    fresh(); skew = -30; gas_test(TEST_GAS); failed_test();         /* one is enough */

    /* A blocked one gets there too late. */
    fresh(); davy_init(&d, now); go(300, false, false); slow_test(36000);
    OK(davy_tested(&d, now) && d.took[0] > 26000 && d.took[0] < 29000 && d.peak[0] >= TEST_PASS);
    fresh(); slow_test(44000); failed_test();

    fresh(); press_test = true; go(1000, false, false); failed_test();   /* no gas */
    fresh(); press_test = true; go(100, false, false); gas = TEST_GAS; go(3000, false, false); failed_test(); /* left on */

    /* What would look like cheating at any other time */
    fresh(); davy_init(&d, now); go(300, false, false); sudden = true; gas_test(TEST_GAS);
    OK(davy_tested(&d, now) && d.state == LOCKED);
    fresh(); davy_init(&d, now); go(300, false, false); press_test = true; go(100, false, false); gas = TEST_GAS; skew = 100;
    go(4000, false, false); skew = 0; go(1000, false, false); gas = 40; go(3000, false, false);
    OK(davy_tested(&d, now) && d.state == LOCKED);

    /* The power stays off, and real trouble still counts. */
    fresh(); press_test = true; OK(go(100, false, false) == TEST); OK(go(5000, true, false) == TEST && !motor());
    bridge = bridge2 = true; OK(go(1000, false, false) == TAMPER);
    fresh(); press_test = true; go(100, false, false); gas = 600; go(1000, false, false); gas = 40;
    go(3000, false, false); locked(TRIP_HIGH, NO_FAULT);
    fresh(); press_test = true; go(100, false, false); unplugged = true; go(1500, false, false); locked(TRIP_FAULT, SILENT);

    /* When it may start */
    running(); press_test = true; OK(go(1000, false, false) == RUN);
    fresh(); gas = 100; go(100, false, false); press_test = true; OK(go(1000, false, false) == LOCKED);
    running(); d.recorded = false; go(100, false, false); d.recorded = true; press_test = true;
    OK(go(1000, false, false) == TRIP_FAULT);
    running(); gas = 300; go(500, false, false); gas = 40; go(4000, false, false); gas_test(TEST_GAS);
    OK(d.state == LOCKED && davy_tested(&d, now));

    /* It wears off, and then stops even a machine that is already running (see expiry()). */
    now += TEST_LASTS_MS;
    fresh(); d.t_test = now - TEST_LASTS_MS; OK(davy_tested(&d, now)); OK(!davy_tested(&d, now + 1) && go(3000, true, false) == LOCKED);
    running(); d.t_test = now - TEST_LASTS_MS; OK(go(3000, false, false) == LOCKED && !motor());
    running(); gas = 200; go(500, false, false); gas = 40; go(4000, false, false);
    OK(go(3000, true, false) == RUN);                               /* ordinary gas does not spoil it */
}

/* Each sensor has a program of its own, and so does the machine. Here they are, talking to Davy at their own pace. */
static int count[SOURCES], says[SOURCES];

static enum davy_state talk(int ms, int quiet, bool start, bool reset)
{
    for (int t = 0; t < ms; t += TICK_MS) {
        now += TICK_MS;
        for (int i = 0; i < SOURCES; i++) {
            count[i] = (count[i] + 1) & COUNT_MASK;
            int bits = i == MACHINE ? motor() | closed() << 1 : says[i] + count[i] % 2;
            if (!(quiet & 1 << i)) davy_hear(&d, i, bits, count[i], now);
        }
        davy_tick(&d, now, start && t == 0, reset && t == 0, false);
    }
    return d.state;
}

static void talking(void)
{
    now += 100000;
    bridge = bridge2 = breaker_stuck = switch_stuck = false;
    davy_init(&d, now);
    says[0] = says[1] = 40;
    talk(PRESS_MS, 0, false, false); /* a press as Davy starts would not count */
    d.t_test = now;
    OK(talk(1500, 0, true, false) == RUN && motor());
    says[0] = says[1] = 85;
    talk(100, 0, false, false);
}

static void silent(int quiet, int who)
{
    talking(); OK(talk(900, quiet, false, false) == RUN);
    OK(talk(400, quiet, false, false) == TRIP_FAULT && d.fault == SILENT && d.who == who && !motor());
    OK(talk(5000, 0, true, false) == TRIP_FAULT && d.who == who);   /* back again, but somebody must look */
}

static void out_of_step(int who, int jump)
{
    talking(); count[who - 1] += jump;
    OK(talk(100, 0, false, false) == TRIP_FAULT && d.fault == OUT_OF_STEP && d.who == who && !motor());
}

static void programs(void)
{
    silent(1 << 0, 1); silent(1 << 1, 2); silent(1 << MACHINE, 3);
    silent(1 << 0 | 1 << 1, 0); silent(7, 0);                       /* not just one of them: blame nobody */

    /* Every message is numbered. One sent twice, left out, or slipped in by somebody else, shows. */
    out_of_step(1, -1); out_of_step(2, -1); out_of_step(3, -1); out_of_step(1, 1); out_of_step(2, 1000);
    talking(); count[0] = count[1] = COUNT_MASK - 5;
    d.heard[0].count = d.heard[1].count = COUNT_MASK - 5; OK(talk(2000, 0, false, false) == RUN); /* the numbers run out */
    talking(); davy_hear(&d, 1, 85, count[1], now); davy_tick(&d, now, false, false, false); OK(d.fault == OUT_OF_STEP);
    talking(); davy_recover(&d, now, LOCKED, 0); count[0] += 77; talk(300, 0, false, false); OK(d.state == LOCKED); /* Davy is new */

    /* Old news under a new number is still old news, and news from the future is a lie. */
    talking(); for (int i = 0; i < 12; i++) { davy_hear(&d, 1, 85 + i % 2, count[1] + 1, now - 1400); talk(100, 1 << 1, false, false); }
    OK(d.state == TRIP_FAULT && d.fault == SILENT && d.who == 2);
    talking(); davy_hear(&d, 0, 85, ++count[0], now + 9999); OK(davy_tick(&d, now, false, false, false) == TRIP_FAULT);

    talking(); int before = d.count; talk(500, 0, false, false); OK(d.count == (before + 5) % FALL_WINDOW); /* all three make one reading */
    talking(); talk(700, 1 << 1, false, false); d.recorded = false; talk(100, 1 << 1, false, false); OK(d.fault == NO_RECORD && d.who == 0);

    /* Either of them can stop it. */
    talking(); says[0] = 300; OK(talk(300, 0, false, false) == TRIP_GAS && !motor());
    talking(); says[1] = 300; OK(talk(300, 0, false, false) == TRIP_GAS && !motor());
    talking(); says[1] = 600; OK(talk(300, 0, false, false) == TRIP_HIGH && !motor());
    talking(); davy_hear(&d, 0, 600, ++count[0], now); OK(talk(300, 0, false, false) == TRIP_HIGH); /* gone before the rest reported */
    /* The gas limit waits for nobody: not for a sensor that has yet to report, nor for a second opinion. */
    for (int i = SENSOR_1; i <= SENSOR_2; i++) {
        talking(); davy_hear(&d, i, 300, ++count[i], now); davy_hear(&d, i, 85, ++count[i], now);
        OK(davy_tick(&d, now, false, false, false) == TRIP_GAS);
        talking(); davy_hear(&d, i, 300, ++count[i], now); OK(talk(100, 0, false, false) == TRIP_GAS);
        talking(); says[i] = 300; OK(talk(100, 1 << !i, false, false) == TRIP_GAS && !motor());
        talking(); says[i] = GAS_TRIP - 2; OK(talk(100, 1 << !i, false, false) == RUN);
    }
    talking(); bridge = bridge2 = true; says[0] = 300; OK(talk(1500, 0, false, false) == TAMPER);
    talking(); OK(!(d.locks) && d.seen[1] >= 85 && d.seen[1] <= 86);
}

static void tests(void)
{
    fresh(); OK(d.state == LOCKED && !motor());
    OK(go(5000, false, false) == LOCKED);                         /* never starts by itself */
    running(); OK(go(60000, false, false) == RUN);

    running(); gas = 100; OK(go(5000, false, false) == RUN);      /* a small puff must not trip */
    gas = 158; OK(go(5000, false, false) == RUN);
    gas = 40; OK(go(5000, false, false) == RUN);
    gas = 159; OK(go(200, false, false) == TRIP_GAS && !motor());
    gas = 40;  OK(go(5000, false, false) == TRIP_GAS);            /* stays off */
    OK(go(2000, true, false) == RUN);                             /* but the crew may start it again */
    /* A jammed button keeps pressing. It must not restart the machine by itself when the gas clears. */
    running(); gas = 300; OK(go(200, false, false) == TRIP_GAS); gas = 40;
    for (int i = 0; i < 20; i++) OK(go(500, true, false) == TRIP_GAS);
    OK(go(PRESS_MS, false, false) == TRIP_GAS && go(2000, true, false) == RUN); /* let go, press again: it does */
    running(); gas = 300; go(200, false, false); gas = 40; go(5000, false, false);
    go(PRESS_MS, true, false); OK(go(2000, true, false) == RUN);  /* exactly the release time is enough */
    fresh(); gas = 150; OK(go(100, true, false) == LOCKED);       /* too much gas to start */
    fresh(); go(100, true, false); gas = 150; OK(go(2000, false, false) == LOCKED);

    /* 5% or more: the sensor may read low from now on, so clean air proves nothing until a reset */
    running(); gas = 458; go(1000, false, false); gas = 40; OK(go(4000, true, false) == RUN || d.state == TRIP_GAS);
    OK(!(d.locks & 1 << TRIP_HIGH));
    running(); gas = 499; go(1000, false, false); gas = 40; go(4000, false, false); locked(TRIP_HIGH, NO_FAULT);
    running(); gas = 600; go(1000, false, true); gas = 40;        /* reset too early */
    go(4000, true, false); locked(TRIP_HIGH, NO_FAULT);
    running(); davy_reading(&d, 600, 600, true, 3, now + 1);      /* gone again before the next tick */
    go(3000, true, false); OK(d.state == TRIP_HIGH && !motor());

    /* the first sensor is bagged or blown with clean air: the second one tells on it */
    running(); gas = 300; sudden = true; skew = 290; go(200, false, false); OK(!motor());  /* believe the bad news */
    running(); gas = 600; skew = 590; go(200, false, false); OK(d.state == TRIP_HIGH);
    fresh(); gas = 150; for (int i = 0; i < 4; i++) { skew = 15 * i + 15; go(100, false, false); } OK(go(2800, true, false) == LOCKED);
    OK(go(400, true, false) == TRIP_FAULT); locked(TRIP_FAULT, DIFFER);
    running(); skew = -60; OK(go(2500, false, false) == RUN);     /* either may be the low one */
    OK(go(700, false, false) == TRIP_FAULT); locked(TRIP_FAULT, DIFFER);
    running(); gas = 100; skew = -50; OK(go(9000, false, false) == RUN); /* small differences are normal */
    running(); skew = -100; go(2500, false, false); skew = -50; go(200, false, false); skew = -20; go(300, false, false);
    skew = -100; OK(go(2500, false, false) == TRIP_FAULT && d.fault == FELL); /* ...but not a sudden drop */

    running(); stuck = true; OK(go(2900, false, false) == RUN);   /* one flat line is enough */
    OK(go(300, false, false) == TRIP_FAULT); locked(TRIP_FAULT, STUCK);
    running(); stuck2 = true; go(3200, false, false); locked(TRIP_FAULT, STUCK);
    running(); davy_reading(&d, 41, -1, true, 3, now + 1);
    OK(davy_tick(&d, now + 1, false, false, false) == TRIP_FAULT);       /* below zero */
    running(); davy_reading(&d, -1, 41, true, 3, now + 1);
    OK(davy_tick(&d, now + 1, false, false, false) == TRIP_FAULT);
    running(); bag = true; gas = 300; OK(go(2900, false, false) == RUN);
    OK(go(300, false, false) == TRIP_FAULT && !motor());

    running(); bridge = true; OK(go(3000, false, false) == RUN);  /* cheat 2: bridge one, or the other */
    gas = 300; go(100, false, false); OK(d.state == TRIP_GAS && !motor());
    gas = 40; go(5000, false, false); OK(go(3000, true, false) == TAMPER); locked(TAMPER, NO_FAULT);
    running(); bridge2 = true; OK(go(3000, false, false) == RUN);
    gas = 300; go(100, false, false); OK(d.state == TRIP_GAS && !motor());
    gas = 40; go(5000, false, false); OK(go(3000, true, false) == TAMPER); locked(TAMPER, NO_FAULT);
    running(); bridge = bridge2 = true; gas = 300;                /* both: can only report it */
    OK(go(1000, false, false) == TAMPER && motor());
    running(); bridge = true; gas = 300; go(100, false, false); gas = 40; go(4000, false, false); /* worst first */
    OK(go(3000, true, false) == TAMPER); bridge = false; gas = 600; go(1000, false, false); gas = 40;
    go(5000, false, true); OK(d.state == TRIP_HIGH);

    /* Cutting coal sets gas free. Sensors that do not notice are covered, whatever the trick. */
    fresh(); share = 70; go(2000, true, false); cutting = 36; OK(go(30000, false, false) == RUN);
    running(); cutting = 20; go(10000, false, false); OK(d.state == TRIP_FAULT && d.fault == BLIND); locked(TRIP_FAULT, BLIND);
    running(); cutting = 27; OK(go(10000, false, false) == RUN);
    fresh(); deaf = true; go(10000, true, false); locked(TRIP_FAULT, BLIND);  /* one is enough */
    fresh(); deaf2 = true; go(10000, true, false); locked(TRIP_FAULT, BLIND);
    running(); go(8000, false, false); cutting = 20; go(2500, false, false); cutting = 40;
    go(500, false, false); cutting = 20; OK(go(2500, false, false) == RUN); /* short dips are normal */
    fresh(); share = 65; OK(go(5000, false, false) == LOCKED);
    fresh(); share = 60; go(200, false, false); locked(TRIP_FAULT, BLIND);   /* cleaner than this mine ever is */

    /* Air does not clear in an instant. The robot miner lowered both sensors just as the gas rose. */
    running(); go(8000, false, false); share = 40; OK(go(200, false, false) == TRIP_FAULT); locked(TRIP_FAULT, FELL);
    fresh(); gas = 150; go(1000, false, false); skew = 35; go(100, false, false); locked(TRIP_FAULT, FELL);
    /* ...nor by more than 2/5 of itself. Lowered while the gas was low and rising, the drop was under 30. */
    running(); cutting = 10; go(3000, false, false); share = 40; gas = 55; go(100, false, false); gas = 300;
    OK(go(10000, false, false) == TRIP_FAULT); locked(TRIP_FAULT, FELL);
    /* Nor does it clear steadily for long. It bagged both, so the readings fell while the gas rose. */
    running(); go(5000, false, false); cutting = 118; go(2000, false, false);
    for (int i = 0; i < 80; i++) { cutting -= 1; go(100, false, false); }
    OK(d.state == TRIP_FAULT && d.fault == FELL);

    /* It restarted Davy every few seconds, before the sensors could be found out. */
    running(); davy_recover(&d, now, RUN, 0); go(1000, true, false); locked(TRIP_FAULT, KILLED);
    running(); davy_recover(&d, now, TRIP_GAS, 0); OK(go(3000, true, false) == LOCKED);  /* nor does a restart pass the gas test */
    gas_test(TEST_GAS); OK(go(3000, true, false) == RUN);
    running(); davy_recover(&d, now, TRIP_FAULT, 1 << TRIP_FAULT); go(3000, true, false); locked(TRIP_FAULT, NO_FAULT);
    running(); davy_recover(&d, now, LOCKED, 1 << TRIP_HIGH); go(3000, true, false); locked(TRIP_HIGH, NO_FAULT);

    running(); d.recorded = false; go(100, false, false); locked(TRIP_FAULT, NO_RECORD);
    running(); unplugged = true; OK(go(1000, false, false) == RUN);
    go(200, false, false); locked(TRIP_FAULT, SILENT);
    fresh(); breaker_stuck = true; OK(go(2000, true, false) == CHECK);
    go(2000, false, false); locked(TRIP_FAULT, NO_PROOF);         /* no proof, no power */
    fresh(); switch_stuck = true; OK(go(2000, true, false) == CHECK2);
    go(3000, false, false); locked(TRIP_FAULT, NO_PROOF);

    /* A dead current sensor would hide a bridged breaker. If the machine has power, it must show some current. */
    fresh(); numb = true; OK(go(3000, true, false) == RUN); go(3000, false, false); locked(TRIP_FAULT, NO_PROOF);
    fresh(); numb = bridge = true; go(6000, true, false); OK(d.state == TRIP_FAULT && d.fault == NO_PROOF && !motor());
    running(); go(8000, false, false); numb = true; OK(go(2500, false, false) == RUN); go(1000, false, false); locked(TRIP_FAULT, NO_PROOF);
    fresh(); numb = true; cutting = 0; go(15000, true, false); locked(TRIP_FAULT, NO_PROOF); /* idle: do not blame the sensors */
    fresh(); numb = true; cutting = 0; go(3000, true, false); numb = false; cutting = 40; OK(go(20000, false, false) == RUN);
    /* A current that comes and goes must not give covered sensors more time. */
    fresh(); deaf = deaf2 = true; go(2000, true, false);
    for (int i = 0; i < 4; i++) { numb = true; go(100, false, false); numb = false; go(2000, false, false); }
    locked(TRIP_FAULT, BLIND);

    running(); now += 5000; davy_reading(&d, 81, 81, true, 3, now - 5000);
    OK(davy_tick(&d, now, false, false, false) == TRIP_FAULT);           /* frozen, then woken on old news */
    running(); now += 5000; davy_reading(&d, 81, 81, true, 3, now);
    OK(davy_tick(&d, now, false, false, false) == TRIP_FAULT && d.fault == SILENT); /* ...or on fresh news */
    running(); for (gas = 150; gas > 40; gas--) OK(go(500, false, false) == RUN); /* gas clearing slowly */
    running(); davy_reading(&d, 81, 81, true, 3, now + 9999);
    OK(davy_tick(&d, now + 100, false, false, false) == TRIP_FAULT);     /* reading from the future */
    running(); davy_reading(&d, GAS_MAX + 1, GAS_MAX + 1, true, 3, now + 1);
    OK(davy_tick(&d, now + 1, false, false, false) == TRIP_HIGH);

    for (int s = LOCKED; s <= TAMPER; s++) OK((davy_permit(s) == 3) == (s == RUN));
    OK(davy_permit(CHECK) == PERMIT_BREAKER && davy_permit(CHECK2) == PERMIT_SWITCH);
}

#define ONE_IN(n) (rand() % ((n) * calm) == 0)

static void trace(void)
{
    srand(1815);
    for (int run = 0; run < 400; run++) {
        bool slow = run % 10 == 1;                /* test gas that creeps up, for about as long as a sensor may take */
        int calm = slow ? 2000 : 1 + run % 4 * 6; /* some runs are chaos, some nearly normal */
        fresh();
        breaker_stuck = run % 10 == 0;
        numb = run % 20 == 3;
        skew = run % 5 ? 0 : 5;
        printf("i %lld\n", (long long)now);
        davy_init(&d, now);
        int test_at = run % 8 ? 4 : -1, steps = slow ? 800 : 300, off = test_at + (slow ? 450 : 40);
        int strength = run % 3 == 1 ? TEST_GAS : (run % 3 ? TEST_TOP : TEST_PASS) - 6 + run % 12; /* some are only just right */
        for (int n = 0; n < steps; n++) {
            if (n == test_at + 1 && !slow) gas = strength;
            if (n > test_at && n < off && slow) gas = 40 + (TEST_GAS - 40) * n / (370 + run / 10);
            if (n == off) gas = 40;
            if (ONE_IN(80)) {
                int was = ONE_IN(10) ? -1 : (int)d.state; /* -1: the saved locks could not be read back */
                printf("k %lld %d %d\n", (long long)now, was, d.locks);
                davy_recover(&d, now, was, d.locks);
            }
            if (ONE_IN(25)) gas = rand() % 10 ? rand() % 260 - 1 : 490 + rand() % 20;
            if (ONE_IN(60)) bag = !bag;
            if (ONE_IN(60)) stuck = !stuck;
            if (ONE_IN(50)) bridge = !bridge;
            if (ONE_IN(60)) bridge2 = !bridge2;
            if (ONE_IN(60)) deaf = !deaf;
            if (ONE_IN(60)) unplugged = !unplugged;
            if (ONE_IN(80)) now += rand() % 1500;
            now += TICK_MS;
            if (ONE_IN(40)) skew = rand() % 3 ? 0 : rand() % 120 - 20;
            int air = gas + (motor() && !deaf ? cutting : 0), h = bag ? gas : air + n % 2, g = stuck ? gas : h - skew;
            if (ONE_IN(60)) numb = !numb;
            if (ONE_IN(90)) cut_off = !cut_off; /* something else opens the breakers: a frozen power gate */
            bool m = motor() && !numb;
            int b = closed();
            int64_t at = now - (!ONE_IN(30) ? 0 : rand() % 2000);
            if (!unplugged) {
                davy_reading(&d, g, h, m, b, at);
                printf("r %d %d %d %d %lld\n", g, h, m, b, (long long)at);
            }
            if (ONE_IN(100)) d.recorded = !d.recorded;
            if (ONE_IN(200)) d.kept = !d.kept;
            if (ONE_IN(150)) d.coal = !d.coal;
            if (d.t_test >= 0 && ONE_IN(150)) { d.t_test -= TEST_LASTS_MS; printf("x %d\n", TEST_LASTS_MS); } /* a day passes */
            bool start = rand() % 8 == 0, reset = rand() % 20 == 0, test = n == test_at || ONE_IN(60);
            davy_tick(&d, now, start, reset, test);
            printf("t %lld %d %d %d %d %d %d %d %d %d\n", (long long)now, start, reset, test, d.state, d.fault, d.recorded,
                   davy_tested(&d, now), d.kept, d.coal);
        }
    }
}

/* A stamp must stay fresh, and old ones stale, however long QNX has been up: QNX's clock counts from boot. */
static void stamps(void)
{
    for (int64_t now = 1000; now < (int64_t)1 << 40; now = now * 3 + 7) {
        int64_t v = stamp(now, 1234);
        OK(stamp_bits(v) == 1234);
        OK(stamp_fresh(v, now) && stamp_fresh(v, now + STALE_MS));
        OK(!stamp_fresh(v, now + STALE_MS + 1) && !stamp_fresh(v, now - 1));
        OK(stamp_time(v, now + 250) == now && stamp_time(v, now - 1) < now - 1000); /* from the future: very old */
    }
}

/* Shared memory that one program writes while others copy it. A copy must be all old or all new, never half. */
struct sample { uint32_t seq; int64_t at; int field[30]; };
static struct sample shared_sample;
static volatile bool writing_done;

static void *writer(void *arg)
{
    (void)arg;
    for (int k = 1; k <= 200000; k++) {
        struct sample s = { .at = k };
        for (int i = 0; i < 30; i++) s.field[i] = k;
        snap_write(&shared_sample, &s, sizeof s);
    }
    writing_done = true;
    return NULL;
}

static bool whole(const struct sample *s)
{
    for (int i = 0; i < 30; i++) if (s->field[i] != s->at) return false;
    return true;
}

static void snapshots(void)
{
    struct sample a = { .at = 7 }, b;
    for (int i = 0; i < 30; i++) a.field[i] = 7;
    snap_write(&shared_sample, &a, sizeof a);
    OK(snap_read(&shared_sample, &b, sizeof b) && whole(&b) && b.at == 7 && !(b.seq & 1));
    shared_sample.seq++; /* a writer that stopped half way, or died there */
    OK(!snap_read(&shared_sample, &b, sizeof b) && (b.seq & 1));
    shared_sample.seq++;
    OK(snap_read(&shared_sample, &b, sizeof b) && whole(&b));

    /* Two threads at once. Count the torn copies a plain copy gets, and those the snapshot lets through: none. */
    long naive = 0, torn = 0, good = 0;
    pthread_t t;
    writing_done = false;
    pthread_create(&t, NULL, writer, NULL);
    while (!writing_done) {
        struct sample c;
        memcpy(&c, (const void *)&shared_sample, sizeof c);
        naive += !whole(&c);
        if (snap_read(&shared_sample, &c, sizeof c)) { good++; torn += !whole(&c); }
    }
    pthread_join(t, NULL);
    OK(torn == 0 && good > 0);
    printf("snapshots: %ld whole copies, %ld torn; a plain copy was torn %ld times\n", good, torn, naive);
}

/* The record's hash chain: known SHA-256 answers, then a record with a line changed, taken out, or cut short. */
static void chained(FILE *f, const char *text, long seq, char prev[17])
{
    char h[17];
    chain_hash(prev, text, strlen(text), h);
    fprintf(f, "%s #%ld 0a1b2c3d %s\n", text, seq, h);
    memcpy(prev, h, 17);
}

static long check_record(const char *lines, struct chain *c)
{
    FILE *f = tmpfile();
    fputs(lines, f);
    rewind(f);
    long breaks = chain_check(f, c);
    fclose(f);
    return breaks;
}

static void chain(void)
{
    static const char *texts[] = { "2026-12-13T01:00:00Z LOCKED 0.40", "2026-12-13T01:00:05Z RUN 0.80",
                                   "2026-12-13T01:00:09Z TRIP_GAS 2.05", "2026-12-13T01:01:00Z TRIP_FAULT 0.40 blind" };
    uint8_t d[32];
    sha256("abc", 3, d);
    OK(d[0] == 0xba && d[1] == 0x78 && d[30] == 0x15 && d[31] == 0xad);
    sha256("", 0, d);
    OK(d[0] == 0xe3 && d[1] == 0xb0 && d[31] == 0x55);
    /* lengths either side of where the padding needs a second block; answers from shasum -a 256 */
    static const struct { int n; const char *want; } as[] = {
        { 55, "9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318" },
        { 64, "ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb" },
        { 112, "f54353008a2553262ecdc4a34749563ba0950e8b0fc8652780b0a614b99683c1" } };
    for (int i = 0; i < 3; i++) {
        char a[112], hex[65];
        memset(a, 'a', sizeof a);
        sha256(a, (size_t)as[i].n, d);
        for (int j = 0; j < 32; j++) snprintf(hex + 2 * j, 3, "%02x", d[j]);
        OK(!strcmp(hex, as[i].want));
    }

    char good[1024] = "an older Davy wrote this line\n", prev[17] = CHAIN_START;
    FILE *f = tmpfile();
    fputs(good, f);
    for (int i = 0; i < 4; i++) chained(f, texts[i], i + 1, prev);
    rewind(f);
    size_t n = fread(good, 1, sizeof good - 1, f);
    good[n] = 0;
    fclose(f);
    struct chain c;
    OK(check_record(good, &c) == 0 && c.lines == 5 && c.unchained == 1 && c.seq == 4 && !strcmp(c.hash, prev));

    char bad[1024];
    strcpy(bad, good); *strstr(bad, "2.05") = '1';            /* the gas made to look lower */
    OK(check_record(bad, &c) == 1 && c.first_break == 4);
    strcpy(bad, good); char *gone = strstr(bad, "2026-12-13T01:00:05Z"), *after = strchr(gone, '\n') + 1;
    memmove(gone, after, strlen(after) + 1);                  /* a line taken out */
    OK(check_record(bad, &c) >= 1 && c.first_break == 3);
    strcpy(bad, good); bad[strlen(bad) - 5] = 0;              /* the last line cut short, as by a power cut */
    OK(check_record(bad, &c) == 1 && c.first_break == 5);
    strcpy(bad, good); strcat(bad, "2026-12-13T01:02:00Z RUN 0.40\n"); /* a line added with no chain */
    OK(check_record(bad, &c) == 1 && c.first_break == 6);
}

/* The coal rule is an experiment. Switched off (as a real mine must, until it is measured there), cutting that frees
 * no gas at the sensors is no longer taken for a covered sensor, and the gas limit is just as quick as before. */
static void coal_rule(void)
{
    running(); d.coal = false; cutting = 0; OK(go(30000, false, false) == RUN && motor());
    gas = 300; OK(go(TICK_MS, false, false) == TRIP_GAS && !motor());
    running(); cutting = 0; gas = 300; OK(go(TICK_MS, false, false) == TRIP_GAS); /* and on it, the same */
    fresh(); d.coal = false; deaf = true; OK(go(10000, true, false) == RUN); /* the price: a sensor deaf from the start goes unseen (on, it locks: see tests()) */
    fresh(); d.coal = false; share = 60; go(200, false, false); OK(d.state == TRIP_FAULT && d.fault == BLIND); /* the clean-air floor stays */
    locked(TRIP_FAULT, BLIND);
}

/* After a reboot the interlock reads its locks back from a file. If it cannot (missing, corrupt, an old format), it
 * does not know what was locked, so an official must look. And if it cannot save them, the machine stops. */
/* The power gate and the breakers (core/gate.h): once their order lapses they stay open, whatever arrives, until they
 * are told "off" and then taken through the start check again, one breaker at a time. */
static void gate_rules(void)
{
    const int B = PERMIT_BREAKER, S = PERMIT_SWITCH, BOTH = PERMIT_SWITCH | PERMIT_BREAKER;
    int64_t t = 5000000;
    struct gate g;
    /* just started: a running permit is not enough, it must be told "off" first */
    gate_init(&g);
    gate_hear(&g, BOTH, t, t);
    OK(gate_obey(&g, t) == 0);
    /* the start check, a step at a time */
    int steps[] = { 0, B, S, BOTH };
    for (int i = 0; i < 4; i++) { t += TICK_MS; gate_hear(&g, steps[i], t, t); }
    OK(gate_obey(&g, t) == BOTH);
    /* a replayed or out-of-order permit is ignored, and so is one from the future */
    gate_hear(&g, B, t - 50, t);
    OK(gate_obey(&g, t) == BOTH);
    gate_hear(&g, 0, t + 5000, t);
    OK(gate_obey(&g, t) == BOTH);
    /* frozen for longer than a permit lasts: open, and a fresh running permit does not close it again */
    t += STALE_MS + TICK_MS;
    OK(gate_obey(&g, t) == 0);
    gate_hear(&g, BOTH, t, t);
    OK(gate_obey(&g, t) == 0);
    /* the same when the fresh permit arrives before it looks at the clock: the gap itself counts */
    gate_init(&g);
    for (int i = 0; i < 4; i++) { t += TICK_MS; gate_hear(&g, steps[i], t, t); }
    t += STALE_MS + TICK_MS;
    gate_hear(&g, BOTH, t, t);
    OK(gate_obey(&g, t) == 0);
    /* told "off", then the whole start check again: it closes */
    for (int i = 0; i < 4; i++) { t += TICK_MS; gate_hear(&g, steps[i], t, t); }
    OK(gate_obey(&g, t) == BOTH);
    /* a delayed permit, already too old to obey, changes nothing */
    gate_hear(&g, 0, t - STALE_MS - 1, t);
    OK(gate_obey(&g, t) == BOTH);
    /* skipping a step of the start check opens it, until it is told "off" */
    gate_init(&g);
    t += TICK_MS; gate_hear(&g, 0, t, t);
    t += TICK_MS; gate_hear(&g, BOTH, t, t);
    OK(gate_obey(&g, t) == 0);
    t += TICK_MS; gate_hear(&g, 0, t, t);
    t += TICK_MS; gate_hear(&g, B, t, t);
    OK(gate_obey(&g, t) == B);
    /* nonsense opens it */
    t += TICK_MS; gate_hear(&g, 7, t, t);
    OK(gate_obey(&g, t) == 0);
    t += TICK_MS; gate_hear(&g, B, t, t);
    OK(gate_obey(&g, t) == 0);
    t += TICK_MS; gate_hear(&g, -1, t, t);
    OK(gate_obey(&g, t) == 0);
    /* opening is always allowed, a step at a time or all at once */
    gate_init(&g);
    for (int i = 0; i < 4; i++) { t += TICK_MS; gate_hear(&g, steps[i], t, t); }
    t += TICK_MS; gate_hear(&g, S, t, t);
    OK(gate_obey(&g, t) == S);
    t += TICK_MS; gate_hear(&g, 0, t, t);
    OK(gate_obey(&g, t) == 0);
}

/* Something other than Davy opened the breakers while it ran: a frozen or restarted power gate. Davy must lock, so
 * that the power cannot come back when that program wakes up: an official looks, then a fresh start check. */
static void interrupted(void)
{
    running();
    cut_off = true;
    go(300, false, false);
    OK(d.state == TRIP_FAULT && d.fault == INTERRUPTED);
    cut_off = false;
    OK(go(3000, true, false) == TRIP_FAULT && !motor()); /* the power gate is back: still off, whoever presses Start */
    locked(TRIP_FAULT, INTERRUPTED);
    /* Davy itself stopping the machine is not an interruption */
    running();
    gas = 300;
    OK(go(500, false, false) == TRIP_GAS);
    gas = 40;
    go(3000, false, false);
    OK(d.state != TRIP_FAULT);
}

/* Woken from a freeze, Davy catches up on what queued meanwhile. The machine still ran for the first second of it,
 * legitimately: that news is older than the stop, so it is not current with the switch open (TAMPER). Seen once in
 * davy.sh under load, when a tick fell in the middle of the catching up. */
static void stale_news(void)
{
    running();
    int64_t froze = d.t_read;
    now = froze + 2000;
    davy_tick(&d, now, false, false, false);
    OK(d.state == TRIP_FAULT && d.fault == SILENT);
    for (int64_t at = froze + TICK_MS; at <= froze + 1000; at += TICK_MS) davy_reading(&d, 40 + (int)(at / TICK_MS % 2), 40, true, 3, at);
    davy_tick(&d, now, false, false, false);
    OK(d.state == TRIP_FAULT && d.fault == SILENT);
    /* current that is newer than the stop is still tampering: a welded contact */
    for (int64_t at = now + TICK_MS; at <= now + 700; at += TICK_MS) davy_reading(&d, 40 + (int)(at / TICK_MS % 2), 40, true, 0, at);
    now += 700;
    davy_tick(&d, now, false, false, false);
    OK(d.state == TAMPER);
}

static void kept_state(void)
{
    fresh(); davy_recover(&d, now, -1, 0);
    OK(go(1000, true, false) == TRIP_FAULT && d.fault == NO_STATE && !davy_tested(&d, now));
    locked(TRIP_FAULT, NO_STATE);
    fresh(); davy_recover(&d, now, TAMPER, 1 << TAMPER); /* read back: the lock stays */
    OK(go(3000, true, false) == TAMPER);
    locked(TAMPER, NO_FAULT);
    running(); d.kept = false;
    OK(go(TICK_MS, false, false) == TRIP_FAULT && d.fault == NO_STATE && !motor());
    locked(TRIP_FAULT, NO_STATE);
}

/* The last gas test lasts TEST_LASTS_MS. Once it is older, the machine stops, and only a new test and a fresh press
 * of Start let it run again. Never by itself. */
static void expiry(void)
{
    int64_t big[] = { 2 * (int64_t)TEST_LASTS_MS, (int64_t)1 << 40, (int64_t)1 << 52 }; /* however long QNX has been up */
    for (int k = 0; k < 3; k++) {
        now = big[k];
        running(); d.t_test = now - TEST_LASTS_MS + TICK_MS;      /* expires two ticks from now */
        OK(go(TICK_MS, false, false) == RUN && davy_tested(&d, now)); /* exactly TEST_LASTS_MS old: still good */
        OK(go(TICK_MS, false, false) == LOCKED && !motor());          /* a millisecond more is too old */
        OK(!davy_tested(&d, now) && go(4000, true, false) == LOCKED); /* and Start does nothing */
        OK(go(60000, false, false) == LOCKED);                        /* nor does waiting */
        gas_test(TEST_GAS); OK(go(2000, true, false) == RUN && motor()); /* a new test does */
    }
    /* A whole shift and more, tick by tick: it runs for exactly as long as the test lasts. */
    running(); int64_t tested = d.t_test;
    OK(go((int)(TEST_LASTS_MS - (now - tested)), false, false) == RUN);
    OK(go(TICK_MS, false, false) == LOCKED && !motor());

    /* Running out during the start check is no better. */
    fresh(); d.t_test = now - TEST_LASTS_MS + 2 * TICK_MS;
    OK(go(TICK_MS, true, false) == CHECK); go(2000, false, false); OK(d.state == LOCKED && !motor());
    /* Nor while stopped for gas: once it clears, Start alone will not do. */
    running(); gas = 300; OK(go(200, false, false) == TRIP_GAS); gas = 40; go(3000, false, false);
    d.t_test = now - TEST_LASTS_MS - 1; OK(go(4000, true, false) == TRIP_GAS && !motor());
    gas_test(TEST_GAS); OK(go(2000, true, false) == RUN);
    /* A fault already throws the test away, so it outlives no lock. */
    running(); stuck = true; go(4000, false, false); OK(d.state == TRIP_FAULT && !davy_tested(&d, now));
    /* The gas limit waits for nothing: not for the other sensor to agree, nor for the coal rule's five seconds. */
    running(); gas = 300; skew = 250; OK(go(TICK_MS, false, false) == TRIP_GAS && !motor()); /* one high, one low */
    running(); OK(go(TICK_MS, false, false) == RUN); gas = 300; OK(go(TICK_MS, false, false) == TRIP_GAS); /* just after start */
    /* Nor a restart. */
    running(); davy_recover(&d, now, LOCKED, 0); OK(!davy_tested(&d, now) && go(4000, true, false) == LOCKED);
}

int main(int argc, char **argv)
{
    if (argc > 1 && !strcmp(argv[1], "--trace")) { trace(); return 0; }
    tests();
    stamps();
    expiry();
    kept_state();
    gate_rules();
    interrupted();
    stale_news();
    coal_rule();
    chain();
    snapshots();
    test_gas();
    programs();
    puts(failures ? "core: FAILED" : "core: all tests pass");
    return failures != 0;
}
