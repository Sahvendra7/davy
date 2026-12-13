#!/bin/bash
# ./judge.sh        on this Mac: unit tests, browser/C parity, the saved attack plans, then every check, demonstration
#                   and release builds
# ./judge.sh qnx    on QNX 8.0 in QEMU: unit tests, then every check without the security policy and then with it,
#                   demonstration and release builds. Start QNX first with qnx/boot.sh, and freshly: the policy stays
#                   loaded until a reboot, so the checks without it must come first.
# Each run's full output goes to evidence/<date>-<commit>-<mac|qnx>/, with SCORECARD.md: what passed, and the times.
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

if [ "$where" = qnx ]; then
    qnx/ssh.sh true 2>/dev/null || { echo "QNX is not up: start it with qnx/boot.sh"; exit 1; }
    qnx/ssh.sh 'secpol -Q' | grep -q 'policy id:0' || { echo "A policy is loaded: reboot QNX (qnx/boot.sh) first"; exit 1; }
    qnx/ssh.sh 'uname -a; secpol -Q | head -1' | clean > "$out/target.txt"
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
