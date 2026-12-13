/* Davy's decision logic. No operating system calls: it builds and tests anywhere. */
#ifndef DAVY_H
#define DAVY_H
#include <stdbool.h>
#include <stdint.h>

/* The crew may restart after TRIP_GAS. The three after it need an official's reset, worst last. */
enum davy_state { LOCKED, CHECK, CHECK2, TEST, RUN, TRIP_GAS, TRIP_FAULT, TRIP_HIGH, TAMPER };
enum davy_fault { NO_FAULT, SILENT, STUCK, DIFFER, BLIND, FELL, NO_PROOF, NO_RECORD, KILLED, FAILED_TEST,
                  OUT_OF_STEP, NO_STATE, INTERRUPTED };

/* What the interlock lets power through. Both open whenever it goes silent. */
enum { PERMIT_SWITCH = 1, PERMIT_BREAKER = 2 };

/* The programs that tell Davy things: one for each sensor, and one for the machine. */
enum { SENSOR_1, SENSOR_2, MACHINE, SOURCES, COUNT_MASK = 0xffff };

/* Our design choices, not regulation. Gas is in hundredths of a percent. */
enum {
    GAS_WARN = 100, GAS_TRIP = 200, GAS_MAX = 10000,
    GAS_HIGH = 500,       /* a common sensor can read falsely low beyond its range */
    GAS_CLEAN = 25,       /* this mine's air is never cleaner than this: set it on the spot */
    GAS_CLIFF = 30,       /* nor does it clear by more than this between two readings */
    CLIFF_SHARE = 60,     /* ...nor to less than this percentage of the last one, as a lowered sensor does */
    COAL_RISE = 25,       /* cutting coal must raise every reading at least this much. An assumption about this simulated
                           * mine, not physics: fixed sensors in a real mine often see no rise for minutes. Measure it on site */
    TICK_MS = 100,        /* how often everything runs                      */
    STALE_MS = 1000,      /* a reading, permit or order older than this is void */
    FLAT_MS = 3000,       /* a live sensor moves a little: true of the simulated ones; real ones that show 0.1% steps do not */
    GAS_DIFFER = 50, DIFFER_MS = 3000, /* two sensors further apart than this, for this long  */
    COAL_MS = 5000,       /* how soon the sensors must notice the cutting   */
    BLIND_MS = 3000,      /* how long a sensor may look covered             */
    FALL_WINDOW = 20, FALL = 5, FALL_WINDOWS = 3, /* averages of 20 readings, falling by 5, 3 times in a row */
    RECORD_MS = 3000,     /* no power for longer than this without a record */
    PRESS_MS = 2000,      /* a start button must be let go for this long    */
    LIVE_MS = 500,        /* current with the switch open: bridged or welded */
    PROOF_MS = 500,       /* no current for this long proves the switch opens */
    CHECK_MS = 3000,      /* give up on the start check                     */
    TEST_GAS = 220, TEST_PASS = 198, TEST_TOP = 242, /* what an official tests the sensors with, and the least and most they may read */
    RESPOND_MS = 30000,   /* ...this soon, as IEC 60079-29-1 asks           */
    TEST_MS = 60000,      /* give up on the gas test                        */
    TEST_LASTS_MS = 24 * 60 * 60 * 1000 /* no running without a test this recent. A demonstration interval, from no rule:
                                         * the US rule asks a calibration every 31 days (30 CFR 75.342) */
};

struct davy {
    enum davy_state state;
    enum davy_fault fault;            /* why it is, or was last, in TRIP_FAULT */
    int who;                          /* ...and which program is to blame: 1, 2, 3 for the machine, or 0 for no one */
    int locks;                        /* bit n is set: state n has happened, and nobody has reset it since */
    bool recorded;                    /* is somebody writing all this down? */
    bool kept;                        /* ...and are the locks saved, so that they outlast a reboot? */
    bool coal;                        /* the experimental coal rule (COAL_RISE) is on. davy_init() turns it on: this
                                       * simulated mine obeys it. A real mine must keep it off until measured there */
    int gas, seen[2], idle[2];        /* the worse reading, both readings, and both before the last start */
    int64_t t_read, t_state;          /* last reading, last new state */
    int64_t t_moved[2];               /* last time each sensor moved */
    int64_t t_live, t_proof, t_differ, t_blind, t_idle; /* start of each run of evidence, -1 for none */
    int64_t t_on;                     /* when the machine first drew current in this run, -1 for not yet */
    int64_t t_stop;                   /* when Davy last left RUN, -1 for never */
    int64_t t_pressed;                /* the last time Start was pressed, counted or not */
    int64_t t_test, t_rise[2];        /* last gas test passed, and when each sensor noticed the gas. -1 for none */
    int peak[2], took[2];             /* the most each read in the test, and how long that took. -1 for not yet */
    struct { int64_t at; int value, count; bool fresh; } heard[SOURCES]; /* the last news from each. at -1: none yet */
    int count, sum[2], last[2], falls[2]; /* for spotting a reading that falls and falls */
};

void davy_init(struct davy *d, int64_t now);
void davy_recover(struct davy *d, int64_t now, int was, int locks); /* after a restart. was -1: nobody knows */
void davy_reading(struct davy *d, int gas, int other, bool motor, int closed, int64_t at);
/* News from one program: a sensor's gas, or the machine's motor (1) and closed breakers (2 and 4). Each is numbered. */
void davy_hear(struct davy *d, int who, int value, int count, int64_t at);
/* start: Start was pressed this tick. It counts only after the button was let go for PRESS_MS. */
enum davy_state davy_tick(struct davy *d, int64_t now, bool start, bool reset, bool test);
bool davy_tested(const struct davy *d, int64_t now); /* have both sensors passed a gas test lately? */
int davy_permit(enum davy_state s);
const char *davy_name(int state);
const char *davy_why(int fault);
#endif
