# QNX 8.0 Codelab: Building a Tamper-Resistant Multi-Process Safety Interlock (Davy)

> **Interactive web version (step progress & copy buttons):** `web/codelab.html` (hosted on GitHub Pages alongside the 3D Mine & 2D Safety Console)  
> **Repository:** https://github.com/Sahvendra7/davy · **Target:** QNX SDP 8.0.5 (`QNX 8.0.0`, `aarch64le`), QEMU (`QEMU_virt`, 2 CPUs) · **License:** Apache-2.0

---

## Step 1: Overview & Threat Model (~3 min)

Standard safety watchdogs ask *"Is the software still alive?"* Official inquiries into underground coal-mine disasters—**Pike River (2010)**, **Upper Big Branch (2010)**, and **Listvyazhnaya (2021)**—show that production pressure pushes insiders to actively defeat methane monitors (bagging sensors, blowing compressed air on heads, bridging breakers, or altering software).

In this codelab you will build, confine, and attack **Davy**, a 7-process anti-tamper methane safety interlock on **QNX 8.0** that assumes an insider may try to fool, bridge, freeze, or kill it.

![Davy 7-process QNX 8.0 system architecture](diagrams/01-system-architecture.svg)

**What you will learn:**
- Splitting a safety controller into **7 isolated QNX processes** (UIDs `800–806`, priorities `10–35`).
- Preventing priority inversion with `ChannelCreate(_NTO_CHF_FIXED_PRIORITY | _NTO_CHF_DISCONNECT)`.
- Verifying kernel sender security types on every message via `ConnectClientInfoExt(..., _NTO_CLIENTINFO_GETTYPEID)`.
- Lending read-only telemetry with anonymous, PID-bound handles (`SHM_ANON` + `shm_create_handle`).
- Locking an **immutable QNX 8.0 security policy** (`policy/davy.secpol`, `policy id: d199be93`) that refuses even confined `root` (`uid 0`) with `EPERM`.
- Proving fail-safe power drop under mid-cut `SIGKILL` and measuring trip latency against a `310 ms` budget.

> **Scope notice:** Simulated mine, simulated sensors, QEMU guest timing (not hardware), not certified for underground deployment.

---

## Step 2: Prerequisites, Clean Host Build & 140,000-Step Parity (~5 min)

**Toolchain:**
- **Target:** QNX SDP 8.0.5 (`qcc` / `aarch64-unknown-nto-qnx8.0.0-gcc`, `secpolcompile`) + `qemu-system-aarch64` (`QEMU_virt`, 2 CPUs)
- **Host:** `cc -std=gnu11`, `make`, `node`, `python3`

```sh
git clone https://github.com/Sahvendra7/davy.git
cd davy
make
make test
```

Expected output:
```text
snapshots: 1240 whole copies, 0 torn; a plain copy was torn 320315 times
core: all tests pass
parity: browser copy matches C over 140000 steps, 1 of them a machine stopped because its gas test ran out
```

---

## Step 3: Deterministic C11 Core & 1-Second Fail-Safe Power Lease (~8 min)

Instead of latching a "RUN" bit that stays on if the interlock crashes, `davy-interlock` refreshes permits every `100 ms` (`TICK_MS`), and `davy-power` drops both breakers automatically if permits lapse past `1000 ms` (`STALE_MS`).

From [`core/davy.h`](../core/davy.h) and [`core/gate.h`](../core/gate.h):
```c
TICK_MS = 100,        /* how often everything runs */
STALE_MS = 1000,      /* a reading, permit or order older than this is void */
TEST_LASTS_MS = 24 * 60 * 60 * 1000 /* official 2.2% gas test required every 24h */
```
```c
if (at <= g->at || at > now || now - at > STALE_MS) return; /* replayed, out of order, or stale */
if (nonsense || now - g->at > STALE_MS || !gate_step(g->bits, bits))
    g->armed = false; /* lapsed, or jumped without stepping cleanly */
```

---

## Step 4: Native QNX 8.0 IPC, Kernel Sender Identity & Anonymous SHM (~10 min)

In [`src/port_qnx.c`](../src/port_qnx.c), Davy uses four QNX Neutrino patterns:

1. **Fixed-priority channels** so low-priority senders cannot drag down high-priority safety receivers:
```c
chid = ChannelCreate(_NTO_CHF_FIXED_PRIORITY | _NTO_CHF_DISCONNECT);
dispatch_t *d = chid == -1 ? NULL : dispatch_create_channel(chid, 0);
if (!d || !name_attach(d, name, 0)) { perror(name); exit(1); }
```

2. **Per-message kernel security-type verification** (`ConnectClientInfoExt`) so `panel_t` cannot send an `official_t` reset command even though both connect to `davy-interlock`:
```c
struct _client_info *who;
if (ConnectClientInfoExt(scoid, &who,
        _NTO_CLIENTINFO_GETGROUPS | _NTO_CLIENTINFO_GETTYPEID) == -1)
    return false;
if (who->flags & _NTO_CI_FULL_GROUPS)
    type = (uint32_t)who->cred.grouplist[who->cred.ngroups];
ClientInfoExtFree(&who);
```

3. **Anonymous, PID-bound, read-only shared memory** (`SHM_ANON` + `shm_create_handle`) for safe telemetry sharing:
```c
lent = shm_open(SHM_ANON, O_RDWR | O_CREAT, 0600);
shm_handle_t h = 0;
if (!ok || lent < 0 || shm_create_handle(lent, info.pid, O_RDONLY, &h, 0) == -1)
    h = 0;
MsgReply(id, EOK, &h, sizeof h);
```

4. **Bounded timeouts & non-blocking pulses** (`TimerTimeout(CLOCK_MONOTONIC, ...)` and `MsgSendPulse`) so a stalled peer can never block the safety loop.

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

---

## Step 6: Boot QNX 8.0 in QEMU & Prove Root Confinement (~10 min)

```sh
qnx/boot.sh
qnx/ssh.sh 'echo up'
POLICY=1 qnx/run.sh
```

Inside QNX (`qnx/ssh.sh`), verify the kernel, immutable policy, 7 isolated processes, and `root` as `visitor_t` getting `EPERM`:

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
```

Reproduce the full automated scorecards (**133/133 policy checks**, **26/26 root confinement checks**):
```sh
./judge.sh qnx
./judge.sh security
```

> **Closing untyped root:** On `main`, untyped console `root` sits outside the policy. The [`system-confinement` branch](https://github.com/Sahvendra7/davy/tree/system-confinement) types every QNX service in `/proc/boot/secpol.bin` and confines `console_t` (**55/55 system checks, 0 failed**, `policy id: 8a50d812`).

---

## Step 7: Live Gas Trip, Hash-Chained Log & Mid-Cut `SIGKILL` (~10 min)

With `POLICY=1 qnx/run.sh` running, open `http://localhost:8077/hmi.html` (auto-detects live QNX `davy-view` telemetry) and run:

```sh
# 1. Official 2.2% reference-gas test & start cutting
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
```

![QNX 8.0 methane trip reaction time vs 310 ms budget](diagrams/03-reaction-time.svg)

---

## Step 8: Adversarial Testing (`core/robot.c`) & Honest Physical Limits (~5 min)

Run Davy's evolutionary adversary (**576,029 attack attempts** across 50 seeds):
```sh
build/robot
```

![Adversarial testing across 50 seeds](diagrams/05-adversarial-testing.svg)

- **0 defeats** with &le; 3 tricks under the 10 s gate; the robot caught the wedged-Start-button flaw (now fixed).
- **3 documented limits** (published openly): bridging both physical breakers (detected & logged, requires upstream hardware trip), 10 s dual-sensor replay / 4 timed tricks (requires a 3rd sensor or signed sensor heads), and bagging both sensors with the experimental coal rule off.
