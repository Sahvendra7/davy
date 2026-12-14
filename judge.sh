#!/bin/bash
# ./judge.sh        on this Mac: unit tests, browser/C parity, the saved attack plans, then every check, demonstration
#                   and release builds
# ./judge.sh qnx    on QNX 8.0 in QEMU: unit tests, then every check without the security policy and then with it,
#                   demonstration and release builds. Start QNX first with qnx/boot.sh, and freshly: the policy stays
#                   loaded until a reboot, so the checks without it must come first.
# ./judge.sh security   on QNX in QEMU: loads the policy, then asks QNX itself which program may reach which, as root
#                   under each of Davy's types, and shows what the policy does not stop. Writes SECURITY_SCORECARD.md.
#                   Run it last, or after a fresh boot: the policy it loads stays until a reboot.
# [IMAGE=DIR] ./judge.sh system   on the QNX that qnx/system-image.sh built, where every QNX service runs under its own
#                   type and the policy loads from the boot image: Davy's security checks and its checks with the policy
#                   (demonstration and release), then qnx/system-check.sh: each service's type, user and work, and what
#                   root over ssh, qnxuser over ssh and root on the console can reach. Writes SYSTEM_SCORECARD.md.
# Each run's full output goes to evidence/<date>-<commit>-<mac|qnx|security>/, with SCORECARD.md: what passed, and the times.
cd "$(dirname "$0")" || exit 1
where=${1:-mac}
commit=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)
git diff --quiet HEAD -- . 2>/dev/null || commit="$commit+changes"
out=evidence/$(date -u +%Y-%m-%d)-$commit-$where
mkdir -p "$out" || exit 1
clean() { sed "s|$PWD|.|g; s|$HOME|~|g"; } # no local paths in what gets shared
run() { # name command...
    name=$1; shift; echo "== $name: $*"
    { "$@"; echo "exit $?"; } 2>&1 | clean > "$out/$name.txt"
    grep -c '^PASS' "$out/$name.txt" | sed 's/^/   passed: /'; grep '^FAIL' "$out/$name.txt"; tail -1 "$out/$name.txt"
}

if [ "$where" = security ]; then
    qnx/ssh.sh true 2>/dev/null || { echo "QNX is not up: start it with qnx/boot.sh"; exit 1; }
    run security env POLICY=1 qnx/run.sh security
    qnx/ssh.sh 'uname -a; secpol -Q | head -1
        for t in interlock_t power_t rig_t sensor1_t sensor2_t panel_t official_t record_t view_t visitor_t; do
            echo "$t: $(secpol -f capability -t $t | grep -E "CHANNEL_CONNECT|SETTYPEID|ABLE_PRIV|SIGNAL|SETUID|XPROCESS" | tr -s " " | tr "\n" ";")"
        done' | clean > "$out/policy.txt"
    f=$out/security.txt
    {
        echo "# Davy security scorecard: commit $commit, $(date -u '+%Y-%m-%d %H:%M UTC')"
        echo; echo "From QNX 8.0 itself, in QEMU, with Davy's policy loaded. Each row: a program running as **root** (uid 0)"
        echo "under that security type, asking QNX to connect to each of Davy's three channels (\`davy-probe connect\`)."
        echo; echo '```'; head -2 "$out/policy.txt"; echo '```'
        echo; echo "| Root, as type | davy-power | davy-interlock | davy-rig |"; echo "|---|---|---|---|"
        sed -n 's/^MATRIX //p' "$f" | while read -r t r; do
            row="| $t"
            for n in power interlock rig; do case ",$r," in *",$n,"*) row="$row | **allowed**";; *) row="$row | refused";; esac; done
            echo "$row |"
        done
        echo; echo "\"refused\" is QNX's own answer, *Operation not permitted*: the policy gives each type \`channel_connect\` only to its wires."
        echo; echo "| Checks (\`davy.sh security\`) | Passed | Failed |"; echo "|---|---:|---:|"
        echo "| Processes, policy, wiring and escalation | $(grep -c '^PASS' "$f") | $(grep -c '^FAIL' "$f") |"
        echo; grep -e '^PASS' -e '^FAIL' "$f" | sed 's/^/- /'
        echo; echo "What the policy does not stop, measured in the same run:"; echo
        grep '^KNOWN' "$f" | sed 's/^KNOWN[A-Z ]*: /- /'
        echo; echo "The privileged abilities each type holds under the loaded policy (\`secpol -f capability\`) are in policy.txt."
    } > "$out/SECURITY_SCORECARD.md"
    echo; cat "$out/SECURITY_SCORECARD.md"
    ! grep -q '^FAIL' "$out"/*.txt
    exit
fi

if [ "$where" = system ]; then
    qnx/ssh.sh 'secpol -Q' 2>/dev/null | grep -q immutable || { echo "Boot the image qnx/system-image.sh built: its policy loads at boot"; exit 1; }
    qnx/ssh.sh 'uname -a; secpol -Q | head -1' | clean > "$out/target.txt"
    run security env POLICY=1 qnx/run.sh security
    run checks-policy env POLICY=1 qnx/run.sh cheat
    run checks-policy-release env POLICY=1 RELEASE=1 qnx/run.sh cheat
    run system qnx/system-check.sh
    {
        echo "# Davy system scorecard: commit $commit, $(date -u '+%Y-%m-%d %H:%M UTC')"
        echo; echo "From QNX 8.0 itself, in QEMU, booted from the image \`qnx/system-image.sh\` built: every QNX service under its"
        echo "own security type and user, and the policy (policy/davy.secpol + policy/system.secpol) loaded from the boot image."
        echo; echo '```'; cat "$out/target.txt"; echo '```'
        echo; echo "| Run | Passed | Failed |"; echo "|---|---:|---:|"
        for f in security checks-policy checks-policy-release system; do
            echo "| $f | $(grep -c '^PASS' "$out/$f.txt") | $(grep -c '^FAIL' "$out/$f.txt") |"
        done
        echo; grep '^NO TYPE\|^AS ROOT' "$out/system.txt" | sed 's/^/- /'
        echo; echo "## System checks"; echo; grep -e '^PASS' -e '^FAIL' "$out/system.txt" | sed 's/^/- /'
        echo; echo "## Measured, and what is still open"; echo
        grep -h '^KNOWN\|^MEASURED' "$out/system.txt" "$out/security.txt" | sed 's/^/- /'
        f=$(grep -h '^FAIL' "$out"/*.txt); [ "$f" ] && { echo; echo "## Failed"; echo; echo "$f" | sed 's/^/- /'; }
    } > "$out/SYSTEM_SCORECARD.md"
    echo; cat "$out/SYSTEM_SCORECARD.md"
    ! grep -q '^FAIL' "$out"/*.txt
    exit
fi

if [ "$where" = qnx ]; then
    qnx/ssh.sh true 2>/dev/null || { echo "QNX is not up: start it with qnx/boot.sh"; exit 1; }
    qnx/ssh.sh 'secpol -Q' | grep -q 'policy id:0' || { echo "A policy is loaded: reboot QNX (qnx/boot.sh) first"; exit 1; }
    qnx/ssh.sh 'uname -a; secpol -Q | head -1' | clean > "$out/target.txt"
    mkdir -p build/qnx # a fresh clone has none yet
    qnx/linux.sh sh -c 'qcc -Vgcc_ntoaarch64le -std=gnu11 -O2 -Wall -Wextra -Icore -Isrc core/test_davy.c core/davy.c core/chain.c -o build/qnx/test-davy' || exit 1
    unit() { qnx/ssh.sh 'cat > /data/test-davy; chmod +x /data/test-davy; cd /data && ./test-davy' < build/qnx/test-davy; }
    run unit unit
    run checks qnx/run.sh cheat
    run checks-release env RELEASE=1 qnx/run.sh cheat
    run checks-policy env POLICY=1 qnx/run.sh cheat
    run checks-policy-release env POLICY=1 RELEASE=1 qnx/run.sh cheat
else
    uname -srm | clean > "$out/target.txt" # no host name
    make -s all || exit 1
    run unit make test
    run checks sh davy.sh cheat
    make -s RELEASE=1 all && run checks-release env RELEASE=1 sh davy.sh cheat
fi

{
    echo "# Davy scorecard: $where, commit $commit, $(date -u '+%Y-%m-%d %H:%M UTC')"
    echo; echo '```'; cat "$out/target.txt"; echo '```'
    echo; echo "| Run | Passed | Failed | Exit |"; echo "|---|---:|---:|---:|"
    for f in "$out"/*.txt; do
        n=$(basename "$f" .txt); [ "$n" = target ] || [ "$n" = unit ] && continue
        echo "| $n | $(grep -c '^PASS' "$f") | $(grep -c '^FAIL' "$f") | $(sed -n 's/^exit //p' "$f" | tail -1) |"
    done
    echo; echo "Unit tests (exit $(sed -n 's/^exit //p' "$out/unit.txt" | tail -1)):"; echo
    grep -h -e '^core:' -e '^parity:' -e '^Davy held' -e 'attempts against Davy' "$out/unit.txt" | sed 's/^/- /'
    [ "$where" = mac ] || echo "- (on QNX: the core tests only; the robot and parity run on the Mac)"
    echo; echo "Reaction time, gas over 2% to both breakers open, in milliseconds:"; echo
    grep '^TIMING' "$out"/checks*.txt | sed 's|^.*/\(.*\)\.txt:TIMING: |- \1, |'
    if [ "$where" = qnx ]; then
        echo; echo "\`policy id:0\` above: no policy was loaded before the first run, as it must be. The policy runs load it."
        echo; echo "QNX runs in QEMU (TCG, 2 processors): guest time, not hardware timing."
    fi
} > "$out/SCORECARD.md"
echo; cat "$out/SCORECARD.md"
! grep -q '^FAIL' "$out"/*.txt
