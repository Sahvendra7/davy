/* The record. It watches the safety program and writes down what it did, in a file the crew cannot edit.
 * It tells the interlock, in a message QNX says came from the recorder, that it is still writing.
 * If it stops, the interlock stops the machine. */
#include "port.h"
#include <stdio.h>
#include <time.h>
#include <unistd.h>

static bool note(const char *path, const char *what, const char *why, int gas)
{
    char when[32];
    time_t t = time(NULL);
    strftime(when, sizeof when, "%Y-%m-%dT%H:%M:%SZ", gmtime(&t));
    FILE *f = fopen(path, "a");
    if (!f) return false;
    bool ok = fprintf(f, "%s %s %d.%02d%s%s\n", when, what, gas / 100, gas % 100, *why ? " " : "", why) > 0 &&
              fflush(f) == 0 && fsync(fileno(f)) == 0;
    return fclose(f) == 0 && ok;
}

int main(int argc, char **argv)
{
    enum { DEAD = -1 };
    int last = DEAD;
    bool broken = false;
    if (argc != 2) { fputs("davy-record FILE\n", stderr); return 2; }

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
