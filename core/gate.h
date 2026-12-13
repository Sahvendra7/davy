/* Obeying timed orders: the power gate obeys the interlock's permits, the breakers obey the power gate's orders.
 * Once an order lapses (its sender was frozen, starved, killed or restarted) they stay open, whatever arrives next,
 * until they are told "off" and then taken through the start check again, one breaker at a time. So a program that
 * wakes up cannot bring the power back with a permit that was good before it stopped: only a new start check can,
 * and Davy locks on an interruption (core/davy.c), so that needs an official first. Old, out-of-order, future and
 * nonsense orders are never obeyed. Times come from CLOCK_MONOTONIC, which keeps counting while a program is stopped. */
#ifndef GATE_H
#define GATE_H
#include "davy.h"

struct gate { int bits; int64_t at; bool armed; };

static inline void gate_init(struct gate *g) { g->bits = 0; g->at = 0; g->armed = false; } /* told "off" first */

/* The start check's order: closing only the second breaker, then only the switch, then both. Opening is always fine. */
static inline bool gate_step(int from, int to)
{
    return (to & ~from) == 0 || (from == 0 && to == PERMIT_BREAKER) || (from == PERMIT_BREAKER && to == PERMIT_SWITCH) ||
           (from == PERMIT_SWITCH && to == (PERMIT_SWITCH | PERMIT_BREAKER));
}

/* An order made at time at arrives now. */
static inline void gate_hear(struct gate *g, int bits, int64_t at, int64_t now)
{
    if (at <= g->at || at > now || now - at > STALE_MS) return; /* replayed, out of order, from the future, or too late */
    bool nonsense = bits & ~(PERMIT_SWITCH | PERMIT_BREAKER);
    if (nonsense || now - g->at > STALE_MS || !gate_step(g->bits, bits)) g->armed = false; /* lapsed, or a step skipped */
    g->bits = nonsense ? 0 : bits;
    g->at = at;
    if (!bits) g->armed = true; /* "off" is the only way back */
}

/* What to close now. */
static inline int gate_obey(struct gate *g, int64_t now)
{
    if (now - g->at > STALE_MS) g->armed = false;
    return g->armed ? g->bits : 0;
}
#endif
