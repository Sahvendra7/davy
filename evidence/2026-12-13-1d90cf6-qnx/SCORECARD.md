# Davy scorecard: qnx, commit 1d90cf6, 2026-12-13 22:55 UTC

```
QNX davy 8.0.0 2026/06/05-16:21:14EDT QEMU_virt aarch64le
policy id:0
```

| Run | Passed | Failed | Exit |
|---|---:|---:|---:|
| checks-policy-release | 133 | 0 | 0 |
| checks-policy | 133 | 0 | 0 |
| checks-release | 8 | 0 | 0 |
| checks | 75 | 2 | 2 |

Unit tests (exit 0):

- core: all tests pass
- (on QNX: the core tests only; the robot and parity run on the Mac)

Reaction time, gas over 2% to both breakers open, in milliseconds:

- checks-policy-release, idle n=8 ms: 144 164 166 187 202 205 206 205 (median 187, worst 206)
- checks-policy-release, busy n=8 ms: 204 204 204 203 203 204 203 203 (median 203, worst 204)
- checks-policy, idle n=8 ms: 201 207 203 203 203 203 204 202 (median 203, worst 207)
- checks-policy, busy n=8 ms: 203 202 204 203 204 203 205 203 (median 203, worst 205)
- checks, idle n=8 ms: 163 169 172 168 154 123 117 204 (median 163, worst 204)
- checks, busy n=8 ms: 203 202 204 204 207 202 203 203 (median 203, worst 207)

`policy id:0` above: no policy was loaded before the first run, as it must be. The policy runs load it.

QNX runs in QEMU (TCG, 2 processors): guest time, not hardware timing.

## The two failures in `checks`, and two repeats

In "Worn-out sensors", Davy was meant to fail the official's gas test (`why=failed_test`). It locked as `why=silent who=0` instead.
That is the interlock's own check (`core/davy.c`: a loop that wakes more than `STALE_MS`, 1 s, after its last reading
locks, since nobody knows what happened in between). The QEMU guest stalled for over a second. The machine stayed off,
but for another reason than the check wanted, so it fails, and is left failing. It never failed in 42 earlier runs.
After a reboot the same run was repeated twice from the same commit: `checks-repeat-1.txt` and `checks-repeat-2.txt`,
77 passed and 0 failed each time.
