/* Simulated gas sensors: what one reads, given the gas around it. A model for testing Davy's logic, not a description
 * of any product, and no measure of any real sensor's accuracy. Where a number comes from is said beside it. */
#ifndef MODEL_H
#define MODEL_H
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

struct sensor_model {
    const char *name;
    int lag_ms;         /* first-order lag: t90 is 2.3 times this */
    int step;           /* shows whole steps of this many hundredths of a percent */
    int span;           /* percent of the gas it reads, after calibration */
    int drift_per_hour; /* hundredths of a percent it creeps up by, each hour */
    int noise;          /* flicker: 0 to this-1 hundredths of a percent */
};
static const struct sensor_model SENSOR_MODELS[] = {
    { "ideal", 0, 1, 100, 0, 5 },      /* what davy-rig always did: instant, flickering by up to 0.04% */
    { "lagged", 13000, 1, 100, 0, 5 }, /* t90 30 s: the slowest IEC 60079-29-1 allows for mines (as cited by Kleinhans 2025) */
    { "fast", 3000, 1, 100, 0, 5 },    /* t90 7 s: illustrative */
    { "stepped", 0, 10, 100, 0, 0 },   /* whole 0.1% steps, still between them, as many displays are: illustrative */
    { "drifting", 0, 1, 100, 10, 5 },  /* creeps up 0.1% an hour: illustrative, not measured */
};
/* A pair of sensors on one machine. "diverse" is two response speeds, nothing more: not NDIR, not catalytic. */
static const struct { const char *name; int first, second; } SENSOR_PAIRS[] = {
    { "ideal", 0, 0 }, { "lagged", 1, 1 }, { "stepped", 3, 3 }, { "drifting", 0, 4 }, { "diverse", 2, 1 },
};
enum { SENSOR_PAIR_COUNT = sizeof SENSOR_PAIRS / sizeof *SENSOR_PAIRS };

struct sensor_now { double level; int64_t since; uint32_t dice; bool started; };

static inline int sensor_pair(const char *name) /* -1 if unknown */
{
    for (int i = 0; i < SENSOR_PAIR_COUNT; i++) if (name && !strcmp(name, SENSOR_PAIRS[i].name)) return i;
    return -1;
}

static inline int sensor_read(const struct sensor_model *m, struct sensor_now *s, int truth, int64_t now, int dt_ms)
{
    if (!s->started) { s->level = truth; s->since = now; s->started = true; if (!s->dice) s->dice = 2463534242u; }
    s->level += (truth - s->level) * dt_ms / (m->lag_ms + dt_ms);
    s->dice ^= s->dice << 13; s->dice ^= s->dice >> 17; s->dice ^= s->dice << 5; /* its own dice, so a seed replays it */
    double v = s->level * m->span / 100 + (double)m->drift_per_hour * (double)(now - s->since) / 3600000.0 +
               (m->noise ? (int)(s->dice % (uint32_t)m->noise) : 0);
    int r = (int)(v / m->step + 0.5) * m->step;
    return r < 0 ? 0 : r > 10000 ? 10000 : r;
}
#endif
