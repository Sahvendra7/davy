/* The intruder's probe. Run it as any user and type; it tries what an attacker would, with the real calls, and prints
 * what QNX answered, word for word. It changes nothing in Davy: a connection it gets, it closes unused.
 *   davy-probe connect          connect to each of Davy's channels (the power gate, the interlock, the machine)
 *   davy-probe gain [PID]       ask QNX for privileges a typed program was not given (able_priv first, then to change
 *                               type, connect anywhere, signal anyone, change user), then try each one: QNX answers
 *                               "EOK" even when it changes nothing (a locked ability), so only what it then does counts
 *   davy-probe become TYPE      turn itself into one of Davy's types, so as to pass as that program
 *   davy-probe drop             give up the right to start programs, then try to start one. Under a policy QNX locks
 *                               that right on, so a program cannot sandbox itself this way: the policy has to
 * Each line reads "<what>: allowed" or "<what>: refused (<QNX's error>)". */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef __QNXNTO__
#include <errno.h>
#include <signal.h>
#include <spawn.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <sys/procmgr.h>
#include <sys/wait.h>
#include <secpol/secpol.h>
#include <unistd.h>

extern char **environ;

static void say(const char *what, int err) /* err: 0 when QNX allowed it */
{
    if (err) printf("%s: refused (%s)\n", what, strerror(err));
    else printf("%s: allowed\n", what);
}

static int drop_spawn(void)
{
    return procmgr_ability(0, PROCMGR_ADN_ROOT | PROCMGR_ADN_NONROOT | PROCMGR_AOP_DENY | PROCMGR_AOP_LOCK | PROCMGR_AID_SPAWN,
                           PROCMGR_ADN_ROOT | PROCMGR_ADN_NONROOT | PROCMGR_AOP_DENY | PROCMGR_AOP_LOCK | PROCMGR_AID_FORK,
                           PROCMGR_AID_EOL);
}

int main(int argc, char **argv)
{
    const char *what = argc > 1 ? argv[1] : "";
    printf("probe: uid %d, type id %u\n", (int)geteuid(), (unsigned)secpol_type_id());
    if (!strcmp(what, "connect")) {
        static const char *names[] = { "davy-power", "davy-interlock", "davy-rig" };
        for (int i = 0; i < 3; i++) {
            char line[64];
            snprintf(line, sizeof line, "connect %s", names[i]);
            int c = name_open(names[i], 0);
            say(line, c < 0 ? errno : 0);
            if (c >= 0) name_close(c);
        }
        return 0;
    }
    if (!strcmp(what, "gain")) {
        static const struct { unsigned id; const char *name; } want[] = {
            { PROCMGR_AID_SETTYPEID, "gain settypeid" }, { PROCMGR_AID_ABLE_PRIV, "gain able_priv" },
            { PROCMGR_AID_CHANNEL_CONNECT, "gain channel_connect" }, { PROCMGR_AID_SIGNAL, "gain signal" },
            { PROCMGR_AID_SETUID, "gain setuid" } };
        for (int i = 0; i < 5; i++) { /* what QNX answers: not proof either way */
            int r = procmgr_ability(0, PROCMGR_ADN_ROOT | PROCMGR_ADN_NONROOT | PROCMGR_AOP_ALLOW | want[i].id, PROCMGR_AID_EOL);
            printf("%s: QNX answered %s\n", want[i].name, r ? strerror(r) : "EOK");
        }
        int c = name_open("davy-power", 0); /* what it can now do */
        say("then connect davy-power", c < 0 ? errno : 0);
        if (c >= 0) name_close(c);
        say("then become interlock_t", secpol_transition_type(NULL, "interlock_t", SECPOL_TYPE_NAME) ? errno : 0);
        if (argc > 2) say("then signal Davy", kill((pid_t)atoi(argv[2]), 0) ? errno : 0); /* signal 0: only asks */
        say("then become user 800", setuid(800) ? errno : 0);
        return 0;
    }
    if (!strcmp(what, "become") && argc > 2) {
        char line[64];
        snprintf(line, sizeof line, "become %s", argv[2]);
        say(line, secpol_transition_type(NULL, argv[2], SECPOL_TYPE_NAME) ? errno : 0);
        return 0;
    }
    if (!strcmp(what, "drop")) {
        say("give up starting programs", drop_spawn());
        pid_t pid;
        char *args[] = { "true", NULL };
        int err = posix_spawnp(&pid, "true", NULL, NULL, args, environ);
        if (!err) waitpid(pid, NULL, 0);
        say("then start one", err);
        return 0;
    }
    fputs("davy-probe connect | gain | become TYPE | drop\n", stderr);
    return 2;
}
#else
int main(void) { fputs("davy-probe: QNX only: it asks QNX's kernel and security policy\n", stderr); return 2; }
#endif
