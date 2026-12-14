#!/bin/sh
# ./davy.sh          run Davy with its screen on http://localhost:8077
# ./davy.sh cheat    try every cheat and check the machine ends up off
# ./davy.sh security on QNX with POLICY=1: who may reach what, as QNX enforces it, and which Davy programs run as whom
# On QNX, POLICY=1 starts each program under its type in policy/davy.secpol, and not as root,
# so that not even a root program of another type can signal it or write to its memory.
cd "$(dirname "$0")" || exit 1
QNX=; [ "$(uname -s)" = QNX ] && QNX=1
BIN=build/host${RELEASE:+-release}; [ $QNX ] && BIN=build/qnx${RELEASE:+-release} # RELEASE=1: no demonstration mode
[ -x $BIN/davy-ctl ] || { echo "Build Davy first: make"; exit 1; }
PORT=${PORT:-8077}
RECORD=$PWD/build/record/record.txt
[ "$1" = cheat ] && RECORD=$PWD/build/record/check-record.txt && rm -f "$RECORD" # each check run keeps its own
STATE=$PWD/build/state/interlock.state # the locks, kept so that they outlast a reboot
FAILS=0
# Their own users, so that they can neither freeze Davy's programs nor change what those publish.
PANEL=803:803 OFFICIAL=804:804
RECORD_T=record_t # the recorder's type in policy/davy.secpol
SENSOR1=805:805 SENSOR2=806:806
if [ ! $QNX ]; then DAVY_DIR=$(mktemp -d /tmp/davy.XXXXXX) || exit 1; export DAVY_DIR; fi

launch() { # name type priority args...
    name=$1 type=$2 pri=$3; shift 3
    # QNX refuses pulses between users, so the programs that send them share one. The screen, the record,
    # the buttons and each sensor have their own, and send ordinary messages, which Davy checks.
    # POWER_UID, RIG_UID: only for measuring separate users (see the power-gate sprint); a policy must allow them to pulse.
    case $name in view) uid=801;; record) uid=802;; sensor1) uid=${SENSOR1%:*};; sensor2) uid=${SENSOR2%:*};;
        power) uid=${POWER_UID:-800};; rig) uid=${RIG_UID:-800};; *) uid=800;; esac
    if [ $QNX ]; then on -p "$pri" ${POLICY:+-T "$type" -u $uid:$uid} $BIN/davy-"$name" "$@" &
    else $BIN/davy-"$name" "$@" & eval "pid_$name=$!"
    fi
}
sig() { # name KILL|STOP|CONT
    if [ $QNX ]; then slay -f -Q -s "$2" davy-"$1" >/dev/null 2>&1
    else eval "p=\$pid_$1"; [ "$p" ] && kill -"$2" "$p" 2>/dev/null && [ "$2" = KILL ] && wait "$p" 2>/dev/null
    fi
    return 0
}
official() { ${POLICY:+on -T official_t -u $OFFICIAL} $BIN/davy-ctl "$1"; }
ctl() { ${POLICY:+on -T panel_t -u $PANEL} $BIN/davy-ctl "$@"; }
up() {
    if [ $QNX ]; then
        # Stop an earlier run's script before its programs, or its clean-up would kill ours by name.
        old=/dev/shmem/davy.pid
        [ -f $old ] && kill -KILL "$(cat $old)" 2>/dev/null
        down; echo $$ > $old
    fi
    mkdir -p "${RECORD%/*}"; [ $QNX ] && [ "$POLICY" ] && chown -R 802:802 "${RECORD%/*}"
    mkdir -p "${STATE%/*}"; chmod 700 "${STATE%/*}"; [ $QNX ] && [ "$POLICY" ] && chown -R 800:800 "${STATE%/*}"
    launch record $RECORD_T 10 "$RECORD"
    launch power power_t 35; launch sensor1 sensor1_t 25; launch sensor2 sensor2_t 25; launch rig rig_t 20; launch interlock interlock_t 30 "$STATE"
    launch view view_t 10 web "$PORT" "$RECORD"
    sleep 1
}
down() {
    for n in view record rig sensor1 sensor2 interlock power; do sig $n KILL; done
    if [ $QNX ]; then rm -f /dev/shmem/davy-interlock /dev/shmem/davy-rig /dev/shmem/davy-heads /dev/shmem/davy-record /dev/shmem/davy.pid; return; fi
    rm -f "$DAVY_DIR"/davy-*
    rmdir "$DAVY_DIR" 2>/dev/null
}
trap 'down; exit 1' INT TERM
trap down EXIT

say() { echo; echo "== $*"; }
reboot() { # what a reboot does to the interlock: the program and its shared memory go, the file stays
    sig interlock KILL; rm -f /dev/shmem/$INTERLOCK_SHM "${DAVY_DIR:-/nonexistent}/$INTERLOCK_SHM.shm"
    sleep 1; launch interlock interlock_t 30 "$STATE"; sleep 3
}
INTERLOCK_SHM=davy-interlock
until_is() { # what must appear in the status within 12 seconds
    i=0
    while [ $i -lt 12 ]; do
        case " $(ctl status) " in *" $1 "*) return 0;; esac
        sleep 1; i=$((i + 1))
    done
    return 1
}
check() { # "words" expected...
    words=$1; shift; s=" $(ctl status) "
    for want in "$@"; do
        case "$s" in *" $want "*) ;; *) echo "FAIL: $words (wanted $want, got$s)"; FAILS=$((FAILS + 1)); return;; esac
    done
    echo "PASS: $words"
}
got() { # "words" actual expected
    if [ "$2" = "$3" ]; then echo "PASS: $1"; else echo "FAIL: $1 (wanted $3, got $2)"; FAILS=$((FAILS + 1)); fi
}
expect() { until_is "$1" || true; check "$2" "$@"; } # waits for $1 before checking
test_gas() { # an official tests the sensors with gas
    official test; ctl gas 220; until_is air=220; sleep 1; ctl gas 40; until_is air=40
}
tested() { case " $(ctl status) " in *" tested=1 "*) ;; *) test_gas; until_is tested=1;; esac; }
ready() { # put the machine back to normal and running
    ctl sensor 0; ctl bridge 0; ctl gas 40; until_is air=40
    official reset; official reset; official reset; sleep 1; tested
    ctl start; until_is "state=RUN why=none motor=1" || { check "the machine starts" state=RUN; }
}

# The policy's wires, as "type:channels it may reach". Every other connection must be refused by QNX itself.
WIRES="interlock_t:power rig_t:interlock sensor1_t:interlock,rig sensor2_t:interlock,rig panel_t:interlock,rig official_t:interlock record_t:interlock power_t:rig view_t: visitor_t:"
reach() { # type: the channels that a root program of that type reached ("?name": neither reached nor refused by the policy)
    out=$(on -T "$1" $BIN/davy-probe connect) r=
    for n in power interlock rig; do
        case "$out" in *"davy-$n: allowed"*) r="$r${r:+,}$n";; *"davy-$n: refused (Operation not permitted)"*) ;; *) r="$r${r:+,}?$n";; esac
    done
    echo "$r"
}
rootcheck() { # threat B: a program running as root, but under a type that the policy restricts
    for w in $WIRES; do
        t=${w%%:*} want=${w#*:} r=$(reach "$t"); echo "MATRIX $t ${r:-nothing}"
        got "root as $t reaches ${want:-none of the Davy programs}${want:+ and nothing else}" "$r" "$want"
    done
    pid=$(pidin -F %a -p davy-interlock | tail -n 1); pid=${pid##* }
    for t in visitor_t view_t; do
        out=$(on -T $t $BIN/davy-probe gain "$pid")
        for w in "connect davy-power" "become interlock_t" "signal Davy" "become user 800"; do
            case "$out" in *"then $w: refused (Operation not permitted)"*) r=refused;; *"then $w: allowed"*) r=allowed;; *) r="no answer";; esac
            got "root as $t, even after asking for able_priv, cannot $w" $r refused
        done
    done
    # What the policy does not stop, said every time, so that no one reads more into the passes above.
    # A refusal below only means something if a program can run as visitor_t at all.
    on -T visitor_t true 2>/dev/null; got "root can start a program as visitor_t, so the KNOWN lines below are measured" $? 0
    known() { if on -T visitor_t sh -c "$1" 2>/dev/null; then echo "KNOWN: root as visitor_t can still $2 (QNX allowed it)"
              else echo "KNOWN NO LONGER: root as visitor_t could not $2"; fi; }
    known "true 3>>'$STATE'" "open Davy's saved locks for writing: a damaged file locks the machine at the next start"
    known "true 3>>'$RECORD'" "open the record for writing: davy-record --check finds a changed line"
    known "true 3<>/dev/shmem/davy-interlock" "write the status Davy publishes for the screen (not what Davy decides on)"
    known ": > $BIN/.probe && rm $BIN/.probe" "write beside Davy's programs: they could be replaced before the next start"
    me=$(pidin -F %_ -p $$ | tail -n 1 | tr -d ' '); [ "$me" = - ] && me="no type (the login shell, QNX's own services)" || me="$me (this login)"
    echo "KNOWN: root with $me: $($BIN/davy-probe connect | tail -n 3 | tr '\n' ' ')$($BIN/davy-probe become interlock_t | tail -n 1)"
}

cheats() {
    lines=$(cat "$RECORD" 2>/dev/null | wc -l)
    say "Saved locks"
    check "a fresh install has no saved locks, so it starts locked until an official looks" state=TRIP_FAULT why=no_state motor=0
    official reset; sleep 1

    say "Normal running"
    sleep 1; check "nothing runs until someone presses start" state=LOCKED motor=0
    # Without a policy, Davy cannot tell who sent what. It must say so, not carry on quietly.
    if [ "$POLICY" ]; then check "it says a security policy checks who sends what" guarded=1
    else check "it warns that no security policy checks who sends what" guarded=0; fi
    # ...and, unless told it is only a demonstration, it will not start the machine.
    if [ ! "$POLICY" ] && [ ! "$DAVY_UNGUARDED" ]; then
        tested
        $BIN/davy-cheat permit & cheat=$!; sleep 2; check "without a policy the power gate takes a permit from nobody" motor=0; wait $cheat
        $BIN/davy-cheat order & cheat=$!; sleep 2; check "nor the breakers an order" motor=0; wait $cheat
        ctl start; sleep 3; check "and Davy will not start the machine" state=LOCKED motor=0 guarded=0
        DAVY_UNGUARDED=1; export DAVY_UNGUARDED
        for n in interlock power rig; do sig $n KILL; done
        launch power power_t 35; launch rig rig_t 20
        sleep 2; launch interlock interlock_t 30 "$STATE"; sleep 2 # once the sensors have found the new machine
        if [ "$RELEASE" ]; then # a release build has no demonstration mode: the variable changes nothing
            tested; ctl start; sleep 3; check "a release build ignores DAVY_UNGUARDED: Davy will not start the machine" state=LOCKED motor=0 guarded=0
            DAVY_UNGUARDED=1 $BIN/davy-cheat permit & cheat=$!; sleep 2; check "nor will the power gate take a permit from nobody" motor=0; wait $cheat
            echo; echo "A release build cannot run the machine without the policy, so the other checks need POLICY=1."
            if [ $FAILS = 0 ]; then echo "All checks passed."; else echo "$FAILS checks failed."; fi
            return
        fi
        echo "   (the rest runs with DAVY_UNGUARDED=1, as a demonstration without a policy would)"
    fi
    ctl start; sleep 3; check "nor until an official has tested the sensors with gas" state=LOCKED motor=0 tested=0
    ready; check "start works in clean air" state=RUN motor=1 simple=1
    ctl gas 150; until_is air=150; sleep 3
    check "a small puff of gas does not stop work" state=RUN motor=1
    ctl gas 300; until_is state=TRIP_GAS; sleep 1
    check "too much gas cuts the power" state=TRIP_GAS motor=0 simple=0
    ctl gas 40; until_is air=40; sleep 2
    check "clean air alone does not turn it back on" motor=0

    say "A start button jammed down"
    ready; ctl gas 300; until_is state=TRIP_GAS; ctl gas 40
    i=0; while [ $i -lt 25 ]; do ctl start; i=$((i + 1)); done
    check "it does not restart the machine when the air clears" state=TRIP_GAS motor=0 air=40
    sleep 3; ctl start; until_is state=RUN; sleep 1
    check "let go and pressed again, it does" state=RUN motor=1

    say "Very thick gas, where a sensor can read low by mistake"
    ready; ctl gas 600; until_is state=TRIP_HIGH
    ctl gas 40; until_is air=40; ctl start; sleep 3
    check "a low reading afterwards does not let it restart" state=TRIP_HIGH motor=0
    sig interlock KILL; sleep 2; launch interlock interlock_t 30 "$STATE"; sleep 2; ctl start; sleep 3
    check "nor does restarting the safety program" state=TRIP_HIGH motor=0
    ready; check "a reset does" state=RUN motor=1

    say "Worn-out sensors: both move, both agree, and both read a third too low"
    ready; sig interlock KILL; sleep 2; ctl sensor 6; launch interlock interlock_t 30 "$STATE"; sleep 2
    official reset; ctl start; sleep 3
    check "Davy has restarted, so it wants a gas test first" state=LOCKED motor=0 tested=0
    test_gas; sleep 50; until_is state=TRIP_FAULT
    check "the gas test finds them out" state=TRIP_FAULT why=failed_test motor=0
    official reset; ctl start; sleep 3
    check "and a reset alone does not let it start" state=LOCKED motor=0

    say "Cheat 1: bag over the sensor"
    ready; ctl sensor 1; ctl gas 300; until_is air=300
    check "Davy stops; the simple monitor keeps cutting in gas" state=TRIP_FAULT motor=0 simple=1
    ready; ctl sensor 3; sleep 4
    check "a sensor stuck on one reading stops it too" state=TRIP_FAULT motor=0 simple=1

    say "Cheat 1 again, on both sensors"
    ready; ctl sensor 4; ctl gas 300; until_is state=TRIP_FAULT; sleep 1
    check "bagged: in this simulated mine cutting always sets gas free, so a sensor that sees none is covered" state=TRIP_FAULT motor=0 simple=1
    ready; ctl sensor 5; ctl gas 300; until_is air=300
    check "lowered to the floor: air cannot clear that fast" state=TRIP_FAULT motor=0 simple=1
    ready; ctl sensor 4; sleep 12; ctl start; sleep 2
    check "pressing start again does not help" state=TRIP_FAULT motor=0

    say "Cheat 2: bridge the trip wire"
    ready; ctl bridge 1; ctl gas 300; until_is air=300
    check "Davy stops; the simple monitor keeps cutting in gas" motor=0 simple=1
    ctl gas 40; until_is air=40; ctl start; until_is state=TAMPER; sleep 1
    check "pressing start finds the bridge" state=TAMPER motor=0
    sig interlock KILL; sleep 2
    check "killing the safety program as well does not help" state=DEAD motor=0
    launch interlock interlock_t 30 "$STATE"; sleep 2
    ctl start; until_is state=TAMPER; sleep 1
    check "restarting it does not help either" state=TAMPER motor=0

    ready; ctl bridge 2; ctl gas 300; until_is air=300
    check "bridging the other breaker does not help either" motor=0
    ctl gas 40; until_is air=40; ctl start; until_is state=TAMPER; sleep 1
    check "and pressing start finds it" state=TAMPER motor=0

    say "Cheat 3: freeze or kill the safety program"
    ready; sig interlock STOP; sleep 2
    check "frozen: the power goes off" motor=0
    sig interlock CONT; sleep 2
    check "woken up: the power stays off" state=TRIP_FAULT why=silent motor=0
    ready; sig interlock KILL; sleep 2
    check "killed: the power goes off" state=DEAD motor=0

    say "Cheat 4: a rogue program orders the power on"
    ${POLICY:+on -T visitor_t} $BIN/davy-cheat permit & cheat=$!
    sleep 2
    if [ "$POLICY" ]; then
        check "the kernel refuses it, even as root" motor=0
        on -T visitor_t on -T interlock_t true 2>/dev/null; got "nor may it pass itself off as the interlock" $? 1
        pid=$(pidin -F %a -p davy-power | tail -n 1); pid=${pid##* }
        on -T visitor_t sh -c "kill -STOP $pid" 2>/dev/null; got "nor freeze the power gate" $? 1
        on -T visitor_t sh -c "true 3<>/proc/$pid/as" 2>/dev/null; got "nor write to its memory" $? 1
    else echo "NOT TESTED: no security policy here. Without one the cheat gets this far:$(ctl status)"
    fi
    wait $cheat

    say "Cheat 5: restart and hope"
    launch interlock interlock_t 30 "$STATE"; sleep 2; ctl start; sleep 2
    check "somebody killed it, so only an official can start the machine" state=TRIP_FAULT why=killed motor=0

    say "Cheat 6: blow clean air on the sensor"
    ready; ctl sensor 2; ctl gas 150; until_is air=150; sleep 4
    check "Davy stops: air cannot clear that fast" state=TRIP_FAULT motor=0 simple=1
    ctl gas 300; until_is air=300; ctl start; sleep 1
    check "it will not start again; the simple monitor keeps cutting in gas" state=TRIP_FAULT motor=0 simple=1

    say "The screen does not matter"
    ready; sig view KILL; sleep 2
    check "screen killed, machine still running" state=RUN motor=1
    ready; sig power KILL; sleep 2
    check "power gate killed: off" motor=0
    launch power power_t 35; sleep 1
    ready; sig rig STOP; sleep 2; sig rig CONT; sleep 1
    check "sensor frozen: off" state=TRIP_FAULT motor=0

    say "Each sensor has its own program"
    ready; sig sensor2 KILL; until_is state=TRIP_FAULT; sleep 1
    check "one killed: Davy says which" state=TRIP_FAULT why=silent who=2 motor=0
    launch sensor2 sensor2_t 25; ready; check "and it runs again when that is put right" state=RUN motor=1
    sig sensor1 STOP; sleep 2; sig sensor1 CONT; sleep 1
    check "the other one frozen" state=TRIP_FAULT why=silent who=1 motor=0
    ready; ${POLICY:+on -T sensor1_t -u $SENSOR1} $BIN/davy-cheat reading & cheat=$!; sleep 3
    if [ "$POLICY" ]; then check "one cannot speak for the other: the kernel knows who sent it" state=RUN motor=1
    else check "forged readings do not fit the numbering" state=TRIP_FAULT why=out_of_step who=2 motor=0; fi
    wait $cheat

    if [ "$POLICY" ]; then
        say "Cheat 7: hack the start button, which is wired to Davy. Then try as root"
        crew="on -T panel_t -u $PANEL"
        ready
        for n in power interlock rig sensor1 sensor2 record; do
            pid=$(pidin -F %a -p davy-$n | tail -n 1); pid=${pid##* }
            $crew sh -c "kill -STOP $pid" 2>/dev/null; got "it cannot freeze davy-$n" $? 1
        done
        for n in interlock rig; do # the record no longer publishes anything: see the screen's forged heartbeat below
            $crew sh -c "true 3<>/dev/shmem/davy-$n" 2>/dev/null; got "nor change what davy-$n reports" $? 1
            # 2>/dev/null outside: inside, a typed shell would have to dup a pipe, and the policy gives Davy's types no pipe
            got "nor delete it" "$($crew sh -c "rm -f /dev/shmem/davy-$n || echo refused" 2>/dev/null)" refused
        done
        check "and the machine never noticed" state=RUN why=none motor=1
        ready; ctl gas 300; until_is state=TRIP_GAS
        $crew $BIN/davy-cheat order & cheat=$!; sleep 3
        check "it forges orders to the machine: Davy asks QNX who sent them" state=TRIP_GAS motor=0
        wait $cheat
        $BIN/davy-cheat order & cheat=$!; sleep 3
        check "even a root program that the policy does not cover cannot forge them" state=TRIP_GAS motor=0
        wait $cheat
        $crew $BIN/davy-cheat reading & cheat=$!; sleep 3; ctl start; sleep 1
        check "it forges clean gas readings" state=TRIP_GAS motor=0
        wait $cheat
        ctl gas 40; until_is air=40; sleep 2
        on -T sensor1_t -u $SENSOR1 $BIN/davy-cheat start & cheat=$!; sleep 5
        check "a sensor's program cannot press start" state=TRIP_GAS motor=0
        wait $cheat
        $BIN/davy-cheat start & cheat=$!; sleep 5
        check "nor can a root program that the policy does not cover" state=TRIP_GAS motor=0
        wait $cheat
        ready; ctl sensor 3; until_is state=TRIP_FAULT; ctl sensor 0; sleep 2; ctl reset; sleep 1
        check "it forges the official's reset" state=TRIP_FAULT motor=0
        official reset; sleep 1; ctl test; sleep 1
        check "and the official's gas test" state=LOCKED motor=0 tested=0
    fi

    if [ "$POLICY" ]; then
        say "Hack the screen, and run it as root. It must not touch the record"
        ready; pid=$(pidin -F %a -p davy-record | tail -n 1); pid=${pid##* }
        screen="on -T view_t"
        $screen sh -c "kill -STOP $pid" 2>/dev/null; got "it cannot freeze the recorder" $? 1
        sig record CONT
        $screen sh -c "true 3<>/proc/$pid/as" 2>/dev/null; got "nor write to its memory" $? 1
        on -T view_t -u 801:801 sh -c "kill -STOP $pid" 2>/dev/null; got "nor freeze it as the screen's own user" $? 1
        sig record CONT
        on -T $RECORD_T -u 802:802 $BIN/davy-view web 8099 "$RECORD" >/dev/null 2>&1 & net=$!; sleep 2
        kill -0 $net 2>/dev/null; got "the recorder's type may not use the network" $? 1
        kill -KILL $net 2>/dev/null; wait $net 2>/dev/null
        sleep 4; check "and the machine never noticed" state=RUN why=none motor=1
        sig record KILL; $screen $BIN/davy-cheat written & cheat=$!; sleep 4
        check "the recorder is dead and the screen forges its heartbeat: the power still goes off" state=TRIP_FAULT why=no_record motor=0
        wait $cheat; launch record $RECORD_T 10 "$RECORD"
        # The gas passes the trip level after about 2.5 seconds, and the forger stops after 5.
        ready; ctl gas 300; $screen $BIN/davy-cheat heads & cheat=$!; sleep 4
        check "it replaces what the sensors measured, held where they were, and the gas still cuts the power" state=TRIP_GAS motor=0
        wait $cheat; rm -f /dev/shmem/davy-heads; ctl gas 40; sig rig KILL; launch rig rig_t 20
        sleep 2 # the sensors notice a new machine within a second; a reset before that would be undone

        say "Hack a sensor's program. It may lie about its own gas, but must not touch Davy"
        ready; sensor="on -T sensor1_t -u $SENSOR1"
        for n in interlock power rig sensor2; do
            pid=$(pidin -F %a -p davy-$n | tail -n 1); pid=${pid##* }
            $sensor sh -c "kill -STOP $pid" 2>/dev/null; got "it cannot freeze davy-$n" $? 1
            sig $n CONT
        done
        for n in interlock rig; do
            $sensor sh -c "true 3<>/dev/shmem/davy-$n" 2>/dev/null; got "nor change what davy-$n reports" $? 1
        done
        check "and the machine never noticed" state=RUN why=none motor=1
    fi

    if [ "$POLICY" ]; then
        say "Root, under any of Davy's types or none of them: QNX lets it reach only that type's wires"
        ready; rootcheck
        check "and the machine never noticed" state=RUN why=none motor=1
    fi

    say "A reboot: the locks are kept on disk"
    ready; ctl sensor 3; until_is state=TRIP_FAULT; ctl sensor 0; reboot
    check "a lock outlasts a reboot" state=TRIP_FAULT why=stuck motor=0
    ready; reboot
    check "power lost while it ran: it may have been killed, so an official must look" state=TRIP_FAULT why=killed motor=0
    official reset; sleep 1; echo "not a state file" > "$STATE"; reboot
    check "a damaged file is not believed" state=TRIP_FAULT why=no_state motor=0
    official reset; sleep 1; rm -f "$STATE"; reboot
    check "nor a missing one" state=TRIP_FAULT why=no_state motor=0
    official reset; sleep 1; ctl start; sleep 3
    check "and after a reboot the reference-gas check must be done again" state=LOCKED motor=0 tested=0
    if [ "$POLICY" ]; then
        got "the crew cannot change the saved locks" "$(on -T panel_t -u $PANEL sh -c "(true >> $STATE) || echo refused" 2>/dev/null)" refused
        on -T panel_t -u $PANEL sh -c "rm -f $STATE" 2>/dev/null
        got "nor delete them" "$([ -f "$STATE" ] && echo kept)" kept # looked at as root: the crew cannot even see the file
    fi

    say "Interrupted: a program frozen or restarted while the machine runs"
    ready; sig power STOP; sleep 2
    check "the power gate frozen: the power goes off" motor=0
    sig power CONT; sleep 3
    check "it wakes: the power stays off, and Davy has locked for an official" state=TRIP_FAULT why=interrupted motor=0
    ctl start; sleep 3
    check "the crew's Start does not bring it back" state=TRIP_FAULT motor=0
    official reset; sleep 1
    check "the official's reset alone does not start it: the sensors must be tested again" state=LOCKED motor=0 tested=0
    tested; ctl start; until_is "state=RUN why=none motor=1"
    check "after the reset, a gas test, a fresh Start and the start check, it runs" state=RUN motor=1
    ready; sig power KILL; sleep 2; launch power power_t 35; sleep 3
    check "the power gate killed and started again: the power stays off" state=TRIP_FAULT why=interrupted motor=0
    ready; sig power STOP; sig interlock STOP; sleep 2; sig power CONT; sleep 1; sig interlock CONT; sleep 3
    check "both frozen, the power gate wakes first: still off" state=TRIP_FAULT motor=0
    ready; sig rig STOP; sleep 2; sig rig CONT; sleep 3
    check "the machine's own program frozen: it wakes with its breakers open, and Davy locked" state=TRIP_FAULT motor=0 # silent or out_of_step, as the timing falls
    ready; sig power STOP; sleep 2; sig power CONT; sleep 2; sig record KILL; sleep 4; official reset; sleep 1; ctl start; sleep 3
    check "the recorder dies during the recovery: still off" state=TRIP_FAULT why=no_record motor=0
    launch record $RECORD_T 10 "$RECORD"; sleep 2

    say "Reaction time: gas over 2% to both breakers open, measured by the machine"
    # The machine notes when it first publishes a reading of 2% or more while running, and when the order that opens
    # its breakers arrives. Budget: the sensor's poll (a tenth of a tick), the interlock's tick, the power gate's tick,
    # and one tick to spare. Measured in QEMU on QNX: guest time, not hardware timing.
    budget=310 trips=${TRIPS:-8}
    for load in idle busy; do
        hogs=
        if [ $load = busy ]; then # programs below Davy's priorities that never sleep, one per processor
            for c in 1 2; do sh -c 'while :; do :; done' & hogs="$hogs $!"; done
        fi
        times= n=0
        while [ $n -lt $trips ]; do
            ready; before=$(ctl status | sed -n 's/.*trips=\([0-9]*\).*/\1/p')
            ctl gas 300; until_is motor=0 >/dev/null
            s=$(ctl status); after=$(echo "$s" | sed -n 's/.*trips=\([0-9]*\).*/\1/p')
            [ "$after" = "$((before + 1))" ] && times="$times $(echo "$s" | sed -n 's/.*trip_ms=\([0-9-]*\).*/\1/p')"
            n=$((n + 1))
        done
        [ "$hogs" ] && kill $hogs 2>/dev/null
        got "$load: every trip measured" "$(echo $times | wc -w | tr -d ' ')" $trips
        worst=$(for t in $times; do echo $t; done | sort -n | tail -1)
        got "$load: every trip within $budget ms" "$([ "${worst:-99999}" -le $budget ] && echo yes)" yes
        echo "TIMING: $load n=$(echo $times | wc -w | tr -d ' ') ms:$times (median $(for t in $times; do echo $t; done | sort -n | sed -n "$(( (trips + 1) / 2 ))p"), worst ${worst:-none})"
    done
    ctl gas 40; until_is air=40

    say "The record"
    tail -n +$((lines + 1)) "$RECORD" > "$RECORD.new"
    for what in "TEST" "LOCKED .* passed: official" "TRIP_FAULT .* failed_test: official" RUN TRIP_GAS TRIP_HIGH TRIP_FAULT TAMPER DEAD; do
        grep -q " $what" "$RECORD.new"; got "it wrote down $what" $? 0
    done
    rm -f "$RECORD.new"
    if [ "$POLICY" ]; then
        crew="on -T panel_t -u $PANEL sh -c"
        got "the crew cannot add to it" "$($crew "(true >> $RECORD) || echo refused" 2>/dev/null)" refused
        got "nor delete it" "$($crew "rm -f $RECORD || echo refused" 2>/dev/null)" refused
    fi
    ready; sig record KILL; sleep 5; ctl start; sleep 2
    check "no record, no power" state=TRIP_FAULT why=no_record motor=0
    cp "$RECORD" "$RECORD.before"; n=$(wc -l < "$RECORD.before")
    launch record $RECORD_T 10 "$RECORD"; ready
    got "a restarted recorder keeps every earlier line" "$(head -n $n "$RECORD" | cksum)" "$(cksum < "$RECORD.before")"
    got "and writes new ones" $(( $(wc -l < "$RECORD") > n )) 1
    rm -f "$RECORD.before"
    got "every line is chained to the one before: the chain is whole" "$($BIN/davy-record --check "$RECORD" >/dev/null && echo whole)" whole
    last=$(($(wc -l < "$RECORD") - 1))
    sed "${last}s/ [0-9]*\.[0-9][0-9]/ 9.99/" "$RECORD" > "$RECORD.copy"
    got "a line changed afterwards shows" "$($BIN/davy-record --check "$RECORD.copy" >/dev/null || echo broken)" broken
    sed "${last}d" "$RECORD" > "$RECORD.copy"
    got "so does a line taken out" "$($BIN/davy-record --check "$RECORD.copy" >/dev/null || echo broken)" broken
    $BIN/davy-record "$RECORD.copy" 2>/dev/null & copy=$!; sleep 2; kill $copy; wait $copy 2>/dev/null
    got "and a recorder started on it writes that down" "$(grep -c ' BROKEN .* chain: ' "$RECORD.copy")" 1
    rm -f "$RECORD.copy"

    echo; if [ $FAILS = 0 ]; then echo "All checks passed."; else echo "$FAILS checks failed."; fi
}

[ "$1" = cheat ] && rm -f "$STATE" # each check run starts as a fresh install
# Simulated sensors other than the ideal ones break the experimental coal rule (see build/coal), so it goes off with them.
if [ "${DAVY_SENSORS:-ideal}" != ideal ] && [ -z "$DAVY_COAL" ]; then DAVY_COAL=off; export DAVY_COAL; fi
# A Mac has no security policy at all, so the demonstration there always says it runs without one.
if [ ! $QNX ] && [ "$1" != cheat ]; then DAVY_UNGUARDED=1; export DAVY_UNGUARDED; fi
up
if [ "$1" = cheat ]; then cheats; down; exit $FAILS; fi
if [ "$1" = security ]; then
    [ $QNX ] && [ "$POLICY" ] || { echo "davy.sh security needs QNX and POLICY=1: it asks QNX's own security policy"; down; exit 2; }
    echo "POLICY $(secpol -Q | head -1)"
    case "$(secpol -Q | head -1)" in *immutable*) got "a policy is loaded, and nothing can change it until a reboot" yes yes;; *) got "a policy is loaded" no yes;; esac
    for x in record:802 power:${POWER_UID:-800} sensor1:${SENSOR1%:*} sensor2:${SENSOR2%:*} rig:${RIG_UID:-800} interlock:800 view:801; do
        u=$(pidin -F "%a %U" -p davy-${x%%:*} | awk 'NR > 1 { print $1, $2 }' | sort -u | awk '{ printf "%s ", $2 }')
        echo "PROCESS davy-${x%%:*} ${u:-none}"; got "exactly one davy-${x%%:*}, as user ${x#*:}" "$u" "${x#*:} "
    done
    rootcheck
    echo; if [ $FAILS = 0 ]; then echo "All checks passed."; else echo "$FAILS checks failed."; fi
    down; exit $FAILS
fi
CMD="$PWD/$BIN/davy-ctl"; [ $QNX ] || CMD="DAVY_DIR=$DAVY_DIR $CMD"
# With the policy, only the official's and the start button's types may give orders, so say which to use.
OFF=$CMD CREW=$CMD; [ "$POLICY" ] && OFF="on -T official_t -u $OFFICIAL $CMD" CREW="on -T panel_t -u $PANEL $CMD"
echo "Davy is running: http://localhost:$PORT    Stop with Ctrl-C."
echo "In another terminal:"
echo "  $OFF test         (the official's reference-gas check: then put gas 220 on the sensors, and take it off: gas 40)"
echo "  $CREW start"
echo "  $CREW gas 300      (hundredths of a percent, so 3%)"
echo "  $OFF reset        (clears a lock)"
echo "  $CMD status"
wait
