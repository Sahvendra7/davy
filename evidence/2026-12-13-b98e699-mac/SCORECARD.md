# Davy scorecard: mac, commit b98e699, 2026-12-13 16:20 UTC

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

- checks, idle n=8 ms: 142 146 163 155 160 155 155 153 (median 155, worst 163)
- checks, busy n=8 ms: 157 158 155 158 159 163 160 159 (median 158, worst 163)
