#!/bin/sh
# core/robot_seeds.sh [FIRST LAST]   run the robot once per seed (default 1 to 50), 8 at a time, and count how often
# each hunt beat the 10 s limit. SUMMARY_ONLY=1 only counts the runs already there. One line per seed in build/seeds/summary.txt, every full run beside it.
cd "$(dirname "$0")/.." || exit 1
make -s build/robot || exit 1
first=${1:-1} last=${2:-50}
mkdir -p build/seeds
[ "$SUMMARY_ONLY" ] || seq "$first" "$last" | xargs -P 8 -I{} sh -c 'build/robot {} > build/seeds/seed-{}.txt; echo "exit $?" >> build/seeds/seed-{}.txt'
# The seconds of each hunt, in the order the robot prints them: monitor, Davy 1, 2, 3 tricks, 4 tricks, bridge both, replay both,
# coal rule off.
for s in $(seq "$first" "$last"); do
    printf '%s ' "$s"; grep -E '^(simple monitor|Davy,)' build/seeds/seed-$s.txt | sed 's/.*tricks: *\([0-9.]*\) seconds.*/\1/' | tr '\n' ' '
    grep -q 'Davy held' build/seeds/seed-$s.txt && echo held || echo BEATEN
done > build/seeds/summary.txt
awk -v n=$((last - first + 1)) '
    { if ($10 == "BEATEN") beaten++; if ($9 >= 60) coal++; if ($5 > worst) worst = $5
      if ($4 >= 8) two++; if ($6 > 10) over++; if ($6 >= 60) k1++; if ($7 >= 60) k3++; if ($8 >= 60) k2++ }
    END { printf "seeds %d. Gate (up to 3 tricks, 10 s) beaten: %d. Worst 3-trick plan: %.1f s\n", n, beaten, worst
          printf "4 tricks over 10 s: %d/%d. Found, 60 s or more of cutting: 4-trick defeat %d/%d, bridge both %d/%d, replay both %d/%d\n",
                 over, n, k1, n, k3, n, k2, n
          printf "Two tricks reaching 8 s or more: %d/%d\n", two, n
          printf "Coal rule off, up to 3 tricks, 60 s or more of cutting: %d/%d\n", coal, n }' build/seeds/summary.txt
