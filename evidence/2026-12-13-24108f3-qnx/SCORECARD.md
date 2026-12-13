# Davy scorecard: qnx, commit 24108f3, 2026-12-13 17:17 UTC

```
QNX davy 8.0.0 2026/06/05-16:21:14EDT QEMU_virt aarch64le
policy id:0
```

| Run | Passed | Failed | Exit |
|---|---:|---:|---:|
| checks-policy-release | 114 | 0 | 0 |
| checks-policy | 114 | 0 | 0 |
| checks-release | 8 | 0 | 0 |
| checks | 77 | 0 | 0 |

Unit tests (exit 0):

- core: all tests pass
- (on QNX: the core tests only; the robot and parity run on the Mac)

Reaction time, gas over 2% to both breakers open, in milliseconds:

- checks-policy-release, idle n=8 ms: 97 101 101 103 101 103 101 101 (median 101, worst 103)
- checks-policy-release, busy n=8 ms: 102 102 111 123 120 102 101 101 (median 102, worst 123)
- checks-policy, idle n=8 ms: 183 178 171 155 164 160 158 155 (median 160, worst 183)
- checks-policy, busy n=8 ms: 174 203 205 202 203 202 203 203 (median 203, worst 205)
- checks, idle n=8 ms: 126 133 152 140 138 149 172 178 (median 140, worst 178)
- checks, busy n=8 ms: 179 182 170 171 147 138 128 134 (median 147, worst 182)

`policy id:0` above: no policy was loaded before the first run, as it must be. The policy runs load it.

QNX runs in QEMU (TCG, 2 processors): guest time, not hardware timing.
