#!/bin/bash
# [IMAGE=DIR] qnx/system-check.sh   on the QNX that qnx/system-image.sh built and qnx/boot.sh started: is every QNX
# service under its own type and user, does each still work, and what can each kind of login reach? It logs in three
# ways, each a real login: root over ssh (Davy's operator), qnxuser over ssh (the administrator, not root), and root on
# the serial console. Every refusal counted below is QNX's own answer to a real attempt, and is followed by a look at
# whether the thing happened anyway. Needs Davy deployed (qnx/run.sh) in /data/davy.
cd "$(dirname "$0")/.." || exit 1
IMG=${IMAGE:-build/image}; FAILS=0
got() { if [ "$2" = "$3" ]; then echo "PASS: $1"; else echo "FAIL: $1 (wanted $3, got $2)"; FAILS=$((FAILS + 1)); fi; }
root() { qnx/ssh.sh "$1" 2>&1; }
admin() { AS=qnxuser qnx/ssh.sh "$1" 2>&1; }
con() { # run $1 on the serial console, wait $2 seconds, and print what it printed
    n=$RANDOM$RANDOM
    { printf '\necho C$((%s))B; %s; echo C$((%s))E\n' "$n" "$1" "$n"; sleep "${2:-3}"; } | nc -U "$IMG/console" >/dev/null 2>&1
    tr -d '\r' < "$IMG/output/serial.log" | awk -v b="C${n}B" -v e="C${n}E" '$0 == e { p = 0 } p; $0 == b { p = 1 }'
}
refused() { case "$1" in *"$2: refused (Operation not permitted)"*) echo refused;; *"$2: allowed"*) echo allowed;; *) echo "no answer";; esac; }

echo "== The policy"
q=$(root 'secpol -Q; ls /proc/boot/secpol.bin')
case "$q" in *immutable*) r=yes;; *) r=no;; esac; got "a policy is loaded, and nothing can change it until a reboot" $r yes
case "$q" in */proc/boot/secpol.bin*) r=yes;; *) r=no;; esac; got "it came from the boot image (/proc/boot/secpol.bin)" $r yes
root '/proc/boot/secpolpush >/dev/null 2>&1'; got "root cannot load another policy" $? 1
echo "$q" | head -1

echo; echo "== Every QNX service under its own type and user"
ps=$(root 'pidin -F "%a %U %_ %N"' | awk 'NR > 1 { print $3, $2, $4 }' | sort -u)
for s in slogger2:slogger_t__run:21 devc-serpl011:devc_t__run:25 fsevmgr:fsevmgr_t__run:48 devb-virtio:devb_t__run:20 \
         random:random_t__run:22 pipe:pipe_t__run:24 devc-pty:devc_pty_t__run:37 dumper:dumper_t__run:30 \
         io-sock:io_sock_t__run:33 dhcpcd:dhcpcd_t:38 sshd:sshd_t:47 qconn:qconn_t:29 mqueue:mqueue_t__run:43 io-usb-otg:io_usb_t:44; do
    n=${s%%:*} t=${s#*:}; u=${t#*:} t=${t%:*}
    r=$(echo "$ps" | awk -v n=$n '$3 == n { print $1 ":" $2 }' | sort -u | tr '\n' ' ')
    got "$n runs as $t, user $u" "$r" "$t:$u "
done
r=$(echo "$ps" | awk '$1 == "-" { print $3 }' | sort -u | tr '\n' ' '); echo "NO TYPE: $r"
got "nothing runs without a type but the kernel (procnto)" "$r" "procnto-smp-instr "
r=$(echo "$ps" | awk '$2 == 0 && $1 != "-" { print $1 }' | sort -u | tr '\n' ' '); echo "AS ROOT: $r"
got "only the logins run as root: the console (console_t) and root's ssh login (user_root_t)" "$r" "console_t user_root_t "

echo; echo "== They still work"
got "the disk: a file written can be read back" "$(root 'echo disk > /data/var/tmp/.check && cat /data/var/tmp/.check && rm /data/var/tmp/.check')" disk
got "random numbers" "$(root 'head -c 32 /dev/urandom | wc -c' | tr -d ' ')" 32
got "pipes" "$(root 'echo pipe | cat')" pipe
r=$(root 'slog2info | wc -l' | tr -d ' '); got "the system log has entries" $([ "${r:-0}" -gt 0 ] && echo yes || echo no) yes
r=$(root 'ifconfig vtnet0' | grep -c 'inet 10\.'); got "the network has its address (dhcpcd)" $r 1
got "root logs in over ssh" "$(root 'id -u; pidin -F %_ -p $$ | tail -n 1 | tr -d " "')" "0
user_root_t"
got "qnxuser logs in over ssh, as itself" "$(admin 'id -u; pidin -F %_ -p $$ | tail -n 1 | tr -d " "')" "1000
user_qnxuser_t"
got "the console answers, as root under console_t" "$(con 'id -u; pidin -F %_ -p $$ | tail -n 1 | tr -d " "')" "0
console_t"

echo; echo "== What each login can reach, with Davy running"
root 'cd /data/davy && sh -c "POLICY=1 nohup sh davy.sh </dev/null >/data/var/tmp/davy.out 2>&1 &"' >/dev/null   # sh -c: a job of the login shell itself keeps ssh open
for i in 1 2 3 4 5 6 7 8 9 10; do sleep 2; pid=$(root 'pidin -F %a -p davy-interlock | tail -n 1' | tr -d ' '); [ "$pid" -gt 0 ] 2>/dev/null && break; done
got "Davy started under the policy" $([ "$pid" -gt 0 ] 2>/dev/null && echo yes || echo no) yes
B=/data/davy/build/qnx
for who in admin con; do
    case $who in admin) w="qnxuser (user_qnxuser_t)";; con) w="console root (console_t)";; esac
    out=$($who "$B/davy-probe connect; $B/davy-probe gain $pid" 5)
    for c in power interlock rig; do got "$w cannot connect to davy-$c" "$(refused "$out" "connect davy-$c")" refused; done
    for x in "connect davy-power" "become interlock_t" "signal Davy" "become user 800"; do
        got "$w, even after asking for able_priv, cannot $x" "$(refused "$out" "then $x")" refused
    done
    r=$($who "on -T interlock_t true 2>/dev/null; echo \$?" | tail -n 1); got "$w cannot start a program as interlock_t" "$r" 1
    r=$($who "on -u 800:800 true 2>/dev/null; echo \$?" | tail -n 1); got "$w cannot start a program as Davy's user" "$r" 1
    r=$($who "kill -STOP $pid 2>/dev/null; echo \$?" | tail -n 1); got "$w cannot freeze the interlock" "$r" 1
    r=$($who "/proc/boot/secpolpush >/dev/null 2>&1; echo \$?" | tail -n 1); got "$w cannot load a policy" "$r" 1
done
known() { # $1 who, $2 shell test, $3 what: said every run, whichever way it goes
    r=$($1 "if ($2) 2>/dev/null; then echo can; else echo cannot; fi" | tail -n 1)
    if [ "$r" = can ]; then echo "KNOWN: $4 can still $3"; else echo "MEASURED: $4 cannot $3"; fi
}
for f in "true 3>>/data/davy/build/state/interlock.state:write Davy's saved locks" "true 3>>/data/davy/build/record/record.txt:write the record" \
         "true 3<>/dev/shmem/davy-interlock:write the status Davy publishes for the screen" "true > $B/.x && rm $B/.x:write beside Davy's programs"; do
    t=${f%%:*} what=${f#*:}
    r=$(admin "if ($t) 2>/dev/null; then echo can; else echo cannot; fi" | tail -n 1); got "qnxuser cannot $what" "$r" cannot
    known con "$t" "$what" "console root"
done
r=$(root 'secpol -f connect -t slogger_t__run; secpol -f connect -t io_sock_t__run; secpol -f connect -t dhcpcd_t; secpol -f connect -t sshd_t; secpol -f connect -t qconn_t' | grep -c 'power_t\|interlock_t\|rig_t')
got "no QNX service may connect to a Davy program (the loaded policy, read back)" "$r" 0
echo "KNOWN: root over ssh is Davy's operator: it starts Davy, so it may become Davy's types ($(root "$B/davy-probe become interlock_t" | tail -n 1))"
root 'slay -f davy-interlock davy-power davy-rig davy-sensor1 davy-sensor2 davy-record davy-view >/dev/null 2>&1; true'

echo; if [ $FAILS = 0 ]; then echo "All checks passed."; else echo "$FAILS checks failed."; fi
exit $FAILS
