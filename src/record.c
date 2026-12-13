/* The record. It watches the safety program and writes down what it did, in a file the crew cannot edit.
 * It tells the interlock, in a message QNX says came from the recorder, that it is still writing.
 * If it stops, the interlock stops the machine. */
#include "port.h"
#include "chain.h"
#include <fcntl.h>
#include <stdio.h>
#include <time.h>
#include <unistd.h>

static struct chain chain; /* where the record's hash chain has got to */
static char session[9];     /* new each time the recorder starts, so that a restart shows */

static bool note(const char *path, const char *what, const char *why, int gas)
{
    char when[32], text[256], hash[17];
    time_t t = time(NULL);
    strftime(when, sizeof when, "%Y-%m-%dT%H:%M:%SZ", gmtime(&t));
    int n = snprintf(text, sizeof text, "%s %s %d.%02d%s%s", when, what, gas / 100, gas % 100, *why ? " " : "", why);
    if (n < 0 || n >= (int)sizeof text) n = (int)sizeof text - 1;
    chain_hash(chain.hash, text, (size_t)n, hash);
    FILE *f = fopen(path, "a");
    if (!f) return false;
    bool ok = fprintf(f, "%s #%ld %s %s\n", text, chain.seq + 1, session, hash) > 0 && fflush(f) == 0 && fsync(fileno(f)) == 0;
    ok &= fclose(f) == 0;
    if (ok) { chain.seq++; memcpy(chain.hash, hash, sizeof hash); }
    return ok;
}

/* Reads the record so far: where its chain got to, and whether it is whole. */
static long reread(const char *path)
{
    FILE *f = fopen(path, "r");
    if (!f) { chain = (struct chain){ .hash = CHAIN_START }; return 0; }
    long breaks = chain_check(f, &chain);
    fclose(f);
    return breaks;
}

int main(int argc, char **argv)
{
    enum { DEAD = -1 };
    int last = DEAD;
    bool broken = false;
    if (argc == 3 && !strcmp(argv[1], "--check")) { /* for an official: is the record whole, and where does it end? */
        long breaks = reread(argv[2]);
        if (!chain.lines && access(argv[2], R_OK) != 0) { perror(argv[2]); return 2; }
        printf("record: %ld lines, %ld from before the chain. ", chain.lines, chain.unchained);
        if (breaks) printf("BROKEN in %ld places, first at line %ld. ", breaks, chain.first_break);
        else printf("The chain is whole. ");
        printf("Last: #%ld %s. Write that down somewhere else: lines cut from the end show only against it.\n", chain.seq, chain.hash);
        return breaks != 0;
    }
    if (argc != 2) { fputs("davy-record FILE    or    davy-record --check FILE\n", stderr); return 2; }
    unsigned char r[4] = { 0 };
    int fd = open("/dev/urandom", O_RDONLY);
    if (fd < 0 || read(fd, r, sizeof r) != (ssize_t)sizeof r) { uint32_t x = (uint32_t)now_ms() ^ (uint32_t)getpid(); memcpy(r, &x, 4); }
    if (fd >= 0) close(fd);
    snprintf(session, sizeof session, "%02x%02x%02x%02x", r[0], r[1], r[2], r[3]);
    long breaks = reread(argv[1]);
    if (breaks) { /* say so in the record itself, chained on, so that the break stays on show */
        char why[96];
        snprintf(why, sizeof why, "chain: the record was changed or cut short, first at line %ld", chain.first_break);
        note(argv[1], "BROKEN", why, 0);
        fprintf(stderr, "record: %s\n", why);
    }

    int interlock = port_peer(INTERLOCK);
    /* shortcut: the file grows for ever, about 40 bytes a line; rotate it if that ever matters */
    for (;; usleep(TICK_MS * 1000)) {
        struct interlock_status i = { 0 };
        int64_t now = now_ms();
        int s = shm_peek(INTERLOCK, &i, sizeof i) && now - i.at < STALE_MS ? i.state : DEAD;
        if (s == CHECK || s == CHECK2 || s == last) {
            if (!broken && access(argv[1], W_OK) == 0) port_tell(interlock, P_WRITTEN, now);
            continue;
        }
        char why[128];
        snprintf(why, sizeof why, "%s", s == TRIP_FAULT ? davy_why(i.fault) : last == RUN && s == LOCKED ? "expired: the last gas test ran out" : "");
        if (s == TRIP_FAULT && i.who)
            snprintf(why, sizeof why, "%s: %s", davy_why(i.fault),
                     i.who == 1 ? "sensor 1's program" : i.who == 2 ? "sensor 2's program" : "the machine's program");
        /* Only an official can start a gas test. Write down what each sensor read, and how long that took. */
        if (last == TEST && (s == LOCKED || (s == TRIP_FAULT && i.fault == FAILED_TEST)))
            snprintf(why, sizeof why, "%s: official's gas test, sensors read %d.%02d and %d.%02d, took %d and %d ms%s",
                     s == LOCKED ? "passed" : davy_why(i.fault), i.peak[0] / 100, i.peak[0] % 100, i.peak[1] / 100,
                     i.peak[1] % 100, i.took[0], i.took[1], i.took[0] < 0 || i.took[1] < 0 ? " (-1: too low, or too late)" : "");
        if (note(argv[1], s == DEAD ? "DEAD" : davy_name(s), why, i.gas)) { last = s; broken = false; }
        else if (!broken) { broken = true; perror(argv[1]); }
    }
}
