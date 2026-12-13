/* The only operating system calls Davy's programs need.
 * port_qnx.c is the real one. port_posix.c lets you try Davy on a Mac or Linux machine. */
#ifndef PORT_H
#define PORT_H
#include "davy.h"
#include <stddef.h>
#include <string.h>

#define POWER "davy-power"
#define INTERLOCK "davy-interlock"
#define RIG "davy-rig"
#define RECORD "davy-record"
#define HEADS "davy-heads"

/* Pulse codes */
enum { P_PERMIT = 1, P_ORDER, P_READING1, P_READING2, P_MACHINE, P_START, P_RESET, P_GAS, P_SENSOR, P_BRIDGE,
       P_SIMPLE_DEAD, P_TEST, P_WRITTEN, P_LEND };

/* Permits, orders and readings carry the time they were made, so old ones queued
 * behind a frozen program are worthless. Low 31 bits: the content. High 33 bits: the time, which
 * wraps every 99 days, so ages are counted round the wrap. One from the future looks 99 days old. */
enum { STAMP_SHIFT = 31 };
static inline int64_t stamp(int64_t now, int bits) { return (int64_t)((uint64_t)now << STAMP_SHIFT) | bits; }
static inline int64_t stamp_age(int64_t v, int64_t now)
{
    return (int64_t)(((uint64_t)now - ((uint64_t)v >> STAMP_SHIFT)) & (UINT64_MAX >> STAMP_SHIFT));
}
static inline int64_t stamp_time(int64_t v, int64_t now) { return now - stamp_age(v, now); }
static inline int stamp_bits(int64_t v) { return (int)(v & 0x7fffffff); }
static inline bool stamp_fresh(int64_t v, int64_t now) { return stamp_age(v, now) <= STALE_MS; }
/* What each message holds: gas, or the machine's motor and breakers; then its number. */
enum { READ_VALUE = 0x3fff, READ_COUNT = 14 };

/* What has been done to the first gas sensor, or to both */
enum { SENSOR_OK, SENSOR_BAGGED, SENSOR_CLEAN_AIR, SENSOR_STUCK, BOTH_BAGGED, BOTH_LOWERED, BOTH_WORN };

int64_t now_ms(void);
void port_open(const char *name);                          /* be reachable under this name   */
/* On QNX, ignores this message unless the kernel says it came from a program of this type. */
void port_only(int code, const char *type);
bool port_guarded(void); /* is a security policy loaded, so that port_only() works? Never on a Mac */
/* Guarded, or started with DAVY_UNGUARDED set, for a demonstration. Otherwise nothing may turn the power on. */
bool port_allowed(void);

/* The interlock's locks, kept in a file so that they outlast a reboot. Safe against a crash or a power cut half way
 * through a write (a new file, synced, then renamed over the old), and a damaged file is noticed and not believed.
 * Not safe against root, or the interlock's own user: either can put back an old file, or delete it, and a deleted or
 * damaged file only locks the machine until an official looks. */
struct kept { char magic[4]; uint32_t version; uint64_t seq; int32_t state, locks, fault, who; uint32_t sum; };
enum { KEPT_VERSION = 1 };
bool kept_save(const char *path, struct kept *k); /* fills in magic, version and sum */
bool kept_load(const char *path, struct kept *k); /* false if missing, short, damaged or of another version */
#ifdef DAVY_RELEASE
static inline bool port_release(void) { return true; }
#else
static inline bool port_release(void) { return false; }
#endif
bool port_wait(int64_t until, int *code, int64_t *value);  /* false when the time is up      */
int port_peer(const char *name);                           /* connects in the background     */
bool port_ready(int peer);
void port_send(int peer, int code, int64_t value);         /* never waits; drops if no peer  */
/* For the buttons. QNX refuses a pulse from another user, so this sends a message: it waits, up to a second. */
void port_tell(int peer, int code, int64_t value);

/* Memory one program writes while others copy it (a seqlock). Its first member is uint32_t seq, odd while it is being
 * written. Copying a struct is many stores, so a plain copy can catch half of an update; this one knows when it did.
 * Word by word, as atomics, so it is never a data race. The size must be a multiple of four. */
static inline void snap_write(void *shared, const void *body, size_t size)
{
    uint32_t *to = shared, seq = __atomic_load_n(&to[0], __ATOMIC_RELAXED);
    __atomic_store_n(&to[0], seq + 1, __ATOMIC_RELAXED);
    __atomic_thread_fence(__ATOMIC_RELEASE);
    for (size_t i = 1; i < size / 4; i++) {
        uint32_t w;
        memcpy(&w, (const char *)body + i * 4, 4);
        __atomic_store_n(&to[i], w, __ATOMIC_RELAXED);
    }
    __atomic_store_n(&to[0], seq + 2, __ATOMIC_RELEASE);
}
/* False if the copy may be torn. Its seq is then odd. */
static inline bool snap_read(const void *shared, void *copy, size_t size)
{
    const uint32_t *from = shared;
    uint32_t seq = __atomic_load_n(&from[0], __ATOMIC_ACQUIRE);
    for (size_t i = 1; i < size / 4; i++) {
        uint32_t w = __atomic_load_n(&from[i], __ATOMIC_RELAXED);
        memcpy((char *)copy + i * 4, &w, 4);
    }
    __atomic_thread_fence(__ATOMIC_ACQUIRE);
    bool whole = !(seq & 1) && __atomic_load_n(&from[0], __ATOMIC_RELAXED) == seq;
    seq |= !whole;
    memcpy(copy, &seq, 4);
    return whole;
}

/* Published for the screen to read. The interlock reads one: its own old locks when it restarts, which can only
 * keep the power off, never turn it on. */
struct interlock_status { uint32_t seq; int64_t at; int state, gas, locks, fault, who, peak[2], took[2], test_left;
                          bool tested, guarded, coal; }; /* test_left: seconds the last gas test still lasts, -1 for none */
/* What each gas sensor measured: the last HEADS_KEPT stamped readings, each with its number, at index number % HEADS_KEPT.
 * The machine writes them; each sensor's program reads its own. */
enum { HEADS_KEPT = 8 };
struct heads { int64_t head[2][HEADS_KEPT]; };
struct rig_status { uint32_t seq; int64_t at; int air, gas, sensor, other, motor, cheat, bridge, simple, trip_ms, trips; };
void *shm_publish(const char *name, size_t size);
/* Memory with no name, which nobody else can open, not even root. A program port_only() allows to send P_LEND may
 * borrow it, read-only. Elsewhere it is a named file like the rest. */
void *shm_lend(const char *name, size_t size);
const void *shm_borrow(int peer, const char *name, size_t size); /* NULL if not now; munmap() it when done */
/* A whole snapshot of what shm_publish() made. False if there is none, or none whole: then the copy's seq is odd. */
bool shm_peek(const char *name, void *copy, size_t size);
#endif
