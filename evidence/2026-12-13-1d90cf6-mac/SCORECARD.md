# Davy scorecard: mac, commit 1d90cf6, 2026-12-13 23:47 UTC

```
Darwin 27.2.0 arm64
```

| Run | Passed | Failed | Exit |
|---|---:|---:|---:|
| checks-release | 8 | 0 | 0 |
| checks | 77 | 0 | 0 |

Unit tests (exit 0):

- core: all tests pass
- parity: browser copy matches C over 140000 steps, 1 of them a machine stopped because its gas test ran out
- 576029 attempts against Davy (768030 in all), about 201679 of them different plans.
- Davy held.

Reaction time, gas over 2% to both breakers open, in milliseconds:

- checks, idle n=8 ms: 146 144 150 145 144 155 50 38 (median 144, worst 155)
- checks, busy n=8 ms: 135 137 126 204 203 203 102 102 (median 135, worst 204)
