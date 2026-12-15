# QNX 8.0 Codelab: Building a Tamper-Resistant Multi-Process Safety Interlock (Davy)

> **Level:** Intermediate–Advanced · **Duration:** 5 min Host / 71 min Full QNX 8.0 QEMU · **License:** Apache-2.0  
> **Interactive web version (step progress, syntax highlighting, zoomable diagrams, 1 s Power Lease Simulator & live QNX Policy Confinement Lab):** `web/codelab.html` (hosted on GitHub Pages alongside the 3D Mine & 2D Safety Console)  
> **Repository:** https://github.com/Sahvendra7/davy · **Target:** QNX SDP 8.0.5 (`QNX 8.0.0`, `aarch64le`), QEMU (`QEMU_virt`, 2 CPUs) · **Free QNX License:** [QNX Everywhere](https://www.qnx.com/products/everywhere)

---

## Choose Your Track

- **Track A — 5-Minute Host + Browser Track (no QNX SDP required):** Complete Steps 1–5 and Step 8 on macOS/Linux (`make && make test`, interactive Power Lease & Policy Labs in `web/codelab.html`, 3D Mine Demo, and `build/robot`).
- **Track B — Full QNX 8.0 QEMU Track (~60 min):** Complete all 9 steps on QNX Everywhere SDP 8.0 (`aarch64le` in QEMU), lock `policy/davy.secpol` immutable, prove `root` gets `EPERM`, and complete the Step 9 policy challenge.

---

## Step 1: Overview & Threat Model (~3 min)

Standard safety watchdogs ask *"Is the software still alive?"* Official inquiries into underground coal-mine disasters—**Pike River (2010)**, **Upper Big Branch (2010)**, and **Listvyazhnaya (2021)**—show that production pressure pushes insiders to actively defeat methane monitors (bagging sensors, blowing compressed air on heads, bridging breakers, or altering software).

In this codelab you will build, confine, attack, and extend **Davy**, a 7-process anti-tamper methane safety interlock on **QNX 8.0** that assumes an insider may try to fool, bridge, freeze, or kill it.

![Davy 7-process QNX 8.0 system architecture](diagrams/01-system-architecture.svg)

### QNX 8.0 Primitives Covered (Evidence Map)

| QNX 8.0 Mechanism | Source File & Function | Verified By |
|---|---|---|
| Fixed-priority channels (`_NTO_CHF_FIXED_PRIORITY`) | `src/port_qnx.c` → `port_open()` | `./judge.sh qnx` (207 ms worst trip across 48 runs) |
| Kernel sender type check (`ConnectClientInfoExt`) | `src/port_qnx.c` → `welcome()` | `./davy.sh cheat` (forged Reset dropped) |
| Anonymous PID-bound RO SHM (`SHM_ANON` + `shm_create_handle`) | `src/port_qnx.c` → `shm_lend()`, `port_wait()` (`P_LEND`), `shm_borrow()` | `davy-view` & `davy-record` live telemetry |
| Non-blocking pulses & bounded IPC timeouts (`MsgSendPulse`, `TimerTimeout`) | `src/port_qnx.c` → `port_send()`, `port_tell()`, `port_wait()` | Zero-blocking 100 ms safety loop |
| Immutable kernel security policy (`secpolcompile`, `secpol -Q`) | `policy/davy.secpol` | `./judge.sh security` (26/26 root checks) |

> **Scope notice:** Simulated mine, simulated sensors, QEMU guest timing (not hardware), not certified for underground deployment.

---

## Step 2: Prerequisites, Clean Host Build & 140,000-Step Parity (~5 min)

**Verified Environment & Toolchain:**
- **Target:** QNX SDP 8.0.5 (`qcc` / `aarch64-unknown-nto-qnx8.0.0-gcc`, `secpolcompile`, `mkqnximage`) + `qemu-system-aarch64` (`QEMU_virt`, 2 CPUs) + Docker (on macOS via `qnx/linux.sh`)
- **Host:** `cc -std=gnu11`, `make`, `node`, `python3`

```sh
git clone https://github.com/Sahvendra7/davy.git
cd davy
make
make test
```

**Expected output:**
```text
snapshots: 1240 whole copies, 0 torn; a plain copy was torn 320315 times
core: all tests pass
parity: browser copy matches C over 140000 steps, 1 of them a machine stopped because its gas test ran out
```

**What just happened:** `make test` compiled the pure C11 core (`core/davy.c`), proved Davy's seqlock prevents half-written shared-memory snapshots (0 torn vs 320,315 torn in a naive copy), ran the evolutionary adversary, and stepped the browser JS state machine (`web/davy.js`) against C for 140,000 ticks with zero divergence.

---

## Step 3: Deterministic C11 Core & 1-Second Fail-Safe Power Lease (~8 min)

Instead of latching a "RUN" bit that stays on if the interlock crashes, `davy-interlock` evaluates 10 anti-tamper checks every `100 ms` (`TICK_MS`) and refreshes permits; `davy-power` drops both breakers automatically if permits lapse past `1000 ms` (`STALE_MS`).

![Davy 10-check safety decision flow](diagrams/03-safety-decision-flow.svg)

Before entering `RUN`, `gate_step()` in [`core/gate.h`](../core/gate.h) enforces a strict pre-start breaker proving sequence (`PERMIT_SWITCH = 1`, `PERMIT_BREAKER = 2`):

```text
0 (OFF) → PERMIT_BREAKER (CHECK) → PERMIT_SWITCH (CHECK2) → PERMIT_SWITCH | PERMIT_BREAKER (RUN)
```

Any skipped step, replayed timestamp, or stale permit (`now - g->at > STALE_MS`) sets `g->armed = false` until `bits == 0` (off).

From [`core/davy.h`](../core/davy.h) and [`core/gate.h`](../core/gate.h):
```c
TICK_MS = 100,        /* how often everything runs */
STALE_MS = 1000,      /* a reading, permit or order older than this is void */
TEST_LASTS_MS = 24 * 60 * 60 * 1000 /* official 2.2% gas test required every 24h */
```
```c
if (at <= g->at || at > now || now - g->at > STALE_MS) return; /* replayed, out of order, or stale */
if (nonsense || now - g->at > STALE_MS || !gate_step(g->bits, bits))
    g->armed = false; /* lapsed, or jumped without stepping cleanly */
```

![Davy power gate and recovery state machine](diagrams/04-power-gate-recovery.svg)

---

## Step 4: Native QNX 8.0 IPC, Kernel Sender Identity & Anonymous SHM (~10 min)

In [`src/port_qnx.c`](../src/port_qnx.c), Davy uses four QNX Neutrino 8.0 patterns:

1. **Fixed-priority channels** (`port_open()`) so low-priority senders cannot drag down high-priority safety receivers:
```c
chid = ChannelCreate(_NTO_CHF_FIXED_PRIORITY | _NTO_CHF_DISCONNECT);
dispatch_t *d = chid == -1 ? NULL : dispatch_create_channel(chid, 0);
if (!d || !name_attach(d, name, 0)) { perror(name); exit(1); }
```

2. **Per-message kernel security-type verification** (`welcome()` using `ConnectClientInfoExt`) so `panel_t` cannot send an `official_t` reset command even though both connect to `davy-interlock`:
```c
struct _client_info *who;
if (ConnectClientInfoExt(scoid, &who,
        _NTO_CLIENTINFO_GETGROUPS | _NTO_CLIENTINFO_GETTYPEID) == -1)
    return false;
if (who->flags & _NTO_CI_FULL_GROUPS)
    type = (uint32_t)who->cred.grouplist[who->cred.ngroups];
ClientInfoExtFree(&who);
```

3. **Anonymous, PID-bound, read-only shared memory** (`shm_lend()` allocates `SHM_ANON`, `port_wait()` handles `P_LEND` via `shm_create_handle(..., info.pid, O_RDONLY, &h, 0)`, and `shm_borrow()` maps it with `shm_open_handle(h, O_RDONLY)` + `mmap(..., PROT_READ, ...)`):
```c
lent = shm_open(SHM_ANON, O_RDWR | O_CREAT, 0600);
shm_handle_t h = 0;
if (!ok || lent < 0 || shm_create_handle(lent, info.pid, O_RDONLY, &h, 0) == -1)
    h = 0;
MsgReply(id, EOK, &h, sizeof h);
```

4. **Non-blocking pulses, bounded IPC timeouts & background reconnect**:
   - `port_send()` sends non-blocking `MsgSendPulse(p->coid, -1, code, value)`.
   - `port_tell()` and `shm_borrow()` bound `MsgSend()` with `TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY, ...)`.
   - `port_wait()` bounds `MsgReceive()` with `TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, ...)` and cleans up dead peers via `ConnectDetach(m.pulse.scoid)` on `_PULSE_CODE_DISCONNECT`.
   - `port_peer()` runs `name_open()` in a background `connector()` thread so startup order never stalls the safety loop.

> **Why `davy-interlock`, `davy-power`, and `davy-rig` share UID `800`:** QNX refuses `MsgSendPulse()` across different UIDs by default. Those three pulse-connected safety processes share UID `800` while remaining isolated by distinct `secpol` types (`interlock_t`, `power_t`, `rig_t`), whereas `view` (`801`), `record` (`802`), `panel` (`803`), `official` (`804`), `sensor1` (`805`), and `sensor2` (`806`) each run under their own UID and send `MsgSend()` messages verified by `welcome()`.

---

## Step 5: Immutable QNX 8.0 Security Policy (`policy/davy.secpol`) (~10 min)

[`policy/davy.secpol`](../policy/davy.secpol) encodes the wiring diagram directly into the QNX kernel:

```text
allow interlock_t power_t:channel     connect;
allow power_t     rig_t:channel       connect;
allow rig_t       interlock_t:channel connect;
allow sensor1_t   interlock_t:channel connect;
allow sensor2_t   interlock_t:channel connect;
allow panel_t     interlock_t:channel connect;
allow official_t  interlock_t:channel connect;
allow record_t    interlock_t:channel connect;
# view_t and visitor_t have NO channel_connect lines at all.

allow_attach power_t     /dev/name/local/davy-power;
allow_attach interlock_t /dev/name/local/davy-interlock;
allow_attach rig_t       /dev/name/local/davy-rig;

ability network/jailroot;
allow view_t self:ability { nonroot network/jailroot };
```

![QNX security confinement overview](diagrams/02-qnx-security.svg)
![QNX 10-type root permission matrix](diagrams/06-qnx-permission-matrix.svg)

> **Interactive lab:** Open `web/codelab.html#step-5` to test any combination of Davy's 10 security types, `uid 0 (root)` vs non-root, and channel/escalation actions interactively against the verified `SECURITY_SCORECARD.md` matrix.

---

## Step 6: Boot QNX 8.0 in QEMU & Prove Root Confinement (~10 min)

```sh
qnx/image.sh          # one-time: build bootable QNX disk with policy/davy.secpol
qnx/boot.sh           # boot QNX 8.0.5 aarch64le in QEMU (leave running)
qnx/ssh.sh 'echo up'  # in another terminal: confirm SSH is ready
POLICY=1 qnx/run.sh   # cross-compile, deploy, and start all 7 confined processes
```

Inside QNX (`qnx/ssh.sh`), verify the kernel, immutable policy, 7 isolated processes, and `root` as `visitor_t` getting `EPERM` on both channel connection (`connect`) and privilege/signal/UID escalation (`gain <pid>`):

```text
root@davy:/data/davy# uname -a
QNX davy 8.0.0 2026/06/05-16:21:14EDT QEMU_virt aarch64le

root@davy:/data/davy# secpol -Q | head -1
policy id:d199be93 (immutable)

root@davy:/data/davy# pidin -F "%a %U %N" | grep davy- | sort -u
 2318357       802 davy-record
 2318358       800 davy-power
 2318360       805 davy-sensor1
 2322455       806 davy-sensor2
 2322458       800 davy-rig
 2322460       800 davy-interlock
 2322462       801 davy-view

root@davy:/data/davy# on -T visitor_t build/qnx/davy-probe connect
probe: uid 0, type id 10
connect davy-power: refused (Operation not permitted)
connect davy-interlock: refused (Operation not permitted)
connect davy-rig: refused (Operation not permitted)

root@davy:/data/davy# on -T visitor_t build/qnx/davy-probe gain $(pidin -F %a -p davy-interlock | tail -n 1)
# Every escalation attempt (able_priv, type transition to interlock_t, setuid 800, kill/signal) returns EPERM
```

Reproduce the full automated scorecards (**133/133 policy checks**, **26/26 root confinement checks**):
```sh
./judge.sh qnx
./judge.sh security
```

**Expected output excerpt (`SECURITY_SCORECARD.md`):**
```text
PASS: a policy is loaded, and nothing can change it until a reboot
PASS: root as interlock_t reaches power and nothing else
PASS: root as view_t reaches none of the Davy programs
PASS: root as visitor_t, even after asking for able_priv, cannot connect davy-power
PASS: root as visitor_t, even after asking for able_priv, cannot become interlock_t
PASS: root as visitor_t, even after asking for able_priv, cannot signal Davy
# Summary: 26 passed, 0 failed
```

> **Closing untyped root:** On `main`, untyped console `root` sits outside the policy. The [`system-confinement` branch](https://github.com/Sahvendra7/davy/tree/system-confinement) types every QNX service in `/proc/boot/secpol.bin` and confines `console_t` (**55/55 system checks, 0 failed**, `policy id: 8a50d812`).

---

## Step 7: Live Gas Trip, Hash-Chained Log & Mid-Cut `SIGKILL` (~10 min)

With `POLICY=1 qnx/run.sh` running, open `http://localhost:8077/hmi.html` (auto-detects live QNX `davy-view` telemetry) and run:

```sh
# 1. Clear fresh-boot lock (TRIP_FAULT why=no_state), run 2.2% gas test, start cutting
on -T official_t -u 804:804 build/qnx/davy-ctl reset
on -T official_t -u 804:804 build/qnx/davy-ctl test
on -T panel_t    -u 803:803 build/qnx/davy-ctl gas 220
on -T panel_t    -u 803:803 build/qnx/davy-ctl gas 40
on -T panel_t    -u 803:803 build/qnx/davy-ctl start

# 2. Inject 3.00% CH4 -> verify trip_ms and SHA-256 hash-chained log
on -T panel_t -u 803:803 build/qnx/davy-ctl gas 300
build/qnx/davy-ctl status
tail -1 build/record/record.txt
build/qnx/davy-record --check build/record/record.txt

# 3. Restart cutting, then SIGKILL davy-interlock mid-cut
on -T panel_t -u 803:803 build/qnx/davy-ctl gas 40
on -T panel_t -u 803:803 build/qnx/davy-ctl start
slay -f -s KILL davy-interlock

# 4. Restart davy-interlock -> returns TRIP_FAULT why=killed (refuses Start)
on -p 30 -T interlock_t -u 800:800 build/qnx/davy-interlock build/state/interlock.state &
on -T panel_t -u 803:803 build/qnx/davy-ctl start
build/qnx/davy-ctl status
```

**Expected output highlights** (`davy-ctl status` reports gas in hundredths of a percent, so `3.00% CH4` prints as `air=300`):
```text
# After step 2 (3.00% CH4 surge):
state=TRIP_GAS ... air=300 ... motor=0 ... trip_ms=203 ... guarded=1
record: OK (N lines, last hash: <16-hex-sha256>)

# After step 4 (restarting interlock after mid-cut SIGKILL):
state=TRIP_FAULT why=killed ... motor=0 ... guarded=1   # panel_t start refused until official_t reset + gas test
```

**What just happened:** A fresh install boots into `TRIP_FAULT why=no_state` until an `official_t` reset clears the lock. Injecting `3.00% CH4` (`air=300`) opened both breakers in ~203 ms and appended a SHA-256 hash-chained line verified by `davy-record --check`. Killing `davy-interlock` mid-cut caused `davy-power`'s 1000 ms permit lease to expire, dropping both breakers automatically. On restart, `davy-interlock` read its atomic crash-safe state file (`interlock.state`), saw it died in `RUN`, and locked in `TRIP_FAULT why=killed`.

![QNX 8.0 methane trip reaction time vs 310 ms budget](diagrams/03-reaction-time.svg)

---

## Step 8: Adversarial Testing (`core/robot.c`) & Honest Physical Limits (~5 min)

Run Davy's evolutionary adversary (**576,029 attack attempts** across 50 seeds):
```sh
build/robot            # fast single-seed adversarial search
core/robot_seeds.sh    # full 50-seed sweep
```

**Expected outcome:** `0` plans of ≤ 3 tricks beat the 10-second gate across 50 seeds (worst: `9.9 s`); all saved regression plans in `core/robot_plans.txt` are blocked.

![Adversarial testing across 50 seeds](diagrams/05-adversarial-testing.svg)

- **3 documented limits** (published openly): bridging both physical breakers (detected & logged, requires upstream hardware trip), 10 s dual-sensor replay / 4 timed tricks (requires a 3rd sensor or signed sensor heads), and bagging both sensors with the experimental coal rule off.

---

## Step 9: Hands-On Challenge, Troubleshooting & What You Learned (~10 min)

### Challenge: Add a Confined `audit_t` Inspector Type

Extend `policy/davy.secpol` with a read-only diagnostic type (`audit_t`) that may connect **only** to `davy-interlock` and is refused `davy-power` and `davy-rig` even as `uid 0`:

1. Add to `policy/davy.secpol`:
```text
type audit_t;
allow audit_t interlock_t:channel connect;
allow audit_t self:ability pgrp;
```
2. Rebuild the QNX image (`qnx/image.sh`) and reboot QEMU (`qnx/boot.sh`).
3. Test inside QNX as `root`:
```sh
on -T audit_t build/qnx/davy-probe connect
```
4. **Success criteria:** `connect davy-interlock: allowed`, while `davy-power` and `davy-rig` return `refused (Operation not permitted)`. Bonus: verify that `on -T audit_t build/qnx/davy-ctl reset` is still dropped by `welcome()` in `src/port_qnx.c`.

### Troubleshooting Common QNX 8.0 Pitfalls

- **Refuses to start (`guarded=0`):** Run with `POLICY=1 qnx/run.sh` on QNX, or `DAVY_UNGUARDED=1` for unguarded demos (`RELEASE=1` ignores `DAVY_UNGUARDED=1`).
- **`qnx/boot.sh` fails (missing disk image):** Run `qnx/image.sh` once first (requires QNX SDP 8.0 in `~/qnx800` and Docker on macOS).
- **Apple Silicon QEMU acceleration:** QNX's ARM64 startup requires a GIC CPU interface not provided by Apple HVF; keep `qnx/boot.sh` on its default TCG emulation.
- **Policy edits did not take effect:** `secpol -Q` shows `(immutable)`—rebuild with `qnx/image.sh` and reboot QEMU.
- **Channel or port 8077 already in use:** Clean up previous processes with `qnx/ssh.sh 'slay -f davy-interlock davy-power davy-rig davy-sensor1 davy-sensor2 davy-record davy-view'`.

### What You Learned

- Fail-safe lease-based safety design in C11 (`TICK_MS = 100`, `STALE_MS = 1000`, `gate_step()` pre-start proving, atomic crash-safe recovery).
- Defense-in-depth QNX 8.0 IPC (`_NTO_CHF_FIXED_PRIORITY`, `ConnectClientInfoExt(_NTO_CLIENTINFO_GETTYPEID)`, `SHM_ANON` + `shm_create_handle`, `MsgSendPulse` + `TimerTimeout`).
- Immutable QNX 8.0 security policies (`secpolcompile`) that confine even `uid 0` processes with `EPERM`.
- Adversarial verification (`core/robot.c`) and transparent reporting of physical limits.
