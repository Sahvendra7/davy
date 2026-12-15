# Davy

**Every gas monitor can be cheated. Davy notices, and the machine stops.**

> **Quick summary** · QNX Global Hackathon 2026
>
> - **Live 3D demo:** https://sahvendra7.github.io/davy/ (offline, runs in the browser)
> - **Live 2D Safety Console:** https://sahvendra7.github.io/davy/hmi.html (2D heading cutaway, oscilloscope & 3D ↔ 2D switcher)
> - **Demo video (2:57):** https://youtu.be/mRgL3kqheIE
> - **Interactive QNX 8.0 Codelab:** [docs/CODELAB.md](docs/CODELAB.md) (interactive web version in [web/codelab.html](web/codelab.html))
> - **Diagrams:** [architecture](#how-it-works), [reading flow](#what-happens-to-every-reading), [power gate](#getting-the-power-back), [root under each type](#root-under-each-type), [reaction time](#what-has-been-shown-and-what-has-not), [robot miner](#the-robot-miner)
> - **Quick start:**
>
> ```bash
> make && make test                       # build and test on the Mac
> ./judge.sh qnx && ./judge.sh security   # run on QNX 8.0.5 and check root confinement
> python3 -m http.server 8078 -d web      # open localhost:8078 (3D) or /hmi.html (2D)
> ```

[![Davy's 3D mine demo: a coal-cutting machine in a simulated heading, with the cheats on the left and Davy's live state on the right](docs/hero.png)](https://sahvendra7.github.io/davy/)

> **Whole-system confinement:** the [`system-confinement`](https://github.com/Sahvendra7/davy/tree/system-confinement) branch boots a QNX image where every service has its own type, with `policy/system.secpol` loaded from `/proc/boot/secpol.bin`.
> It passes 55/55 system, 27/27 security and 134/134 policy checks, and console `root` stays confined ([scorecard](https://github.com/Sahvendra7/davy/blob/system-confinement/evidence/2026-12-14-f5ea2d6-system/SYSTEM_SCORECARD.md)).

> **Simulation.** Davy runs on QNX 8.0.5 (ARM, in QEMU) and on a Mac, against a simulated machine with two simulated gas
> sensors. It has no physical methane sensor, drives no real machine, is not certified, and must never be used in a mine.

Coal seams leak methane, which explodes. US law says a coal-cutting machine's gas monitor must cut the
power [at 2% methane, or whenever the monitor is not working properly](https://www.law.cornell.edu/cfr/text/30/75.342).
Stopping the machine stops production, so people cheat: they
[cover the sensor or wire around the trip switch](https://www.msha.gov/compliance-and-enforcement/compliance-assistance/program-information-bulletins/p10-12).
After 29 miners died at Upper Big Branch, a former manager
[admitted charges that included having a gas monitor disabled](https://news.yahoo.com/mine-official-gets-nearly-2-165602120.html).

It is not one mine. [The inquiry into Pike River](https://pikeriver.royalcommission.govt.nz/vwluResources/Final-Report-Vol2-Ch10/$file/Vol2-Chapter10-only.pdf), where 29 men died in 2010, lists the tricks used there:

| What was done at Pike River | What Davy does |
|---|---|
| A plastic bag over the gas sensor | Compares it with a second sensor. Power off |
| Clean compressed air blown on the sensor | No air clears that fast. Power off |
| Metal clips to keep the machine running | Finds the bridged breaker and locks out |
| A sensor stuck on one reading, and nobody looked into it | Power off after three seconds |
| At least 14 reports of cheating. Written ones vanished | Keeps a record the crew cannot edit or delete |

## For judges: five minutes

1. **The idea.** A gas monitor that cannot be cheated quietly. The table above is a real inquiry's list of cheats; each
   is tried, end to end, against Davy's own programs on QNX. Its own new idea, the coal rule, is below, with its limits.
2. **What is QNX's job.** Seven programs, one job each, talking by QNX message passing. The kernel tells Davy who sent
   each message, and the security policy decides who may send what: a hacked screen, button or sensor program cannot
   order the power on, freeze Davy or touch its memory. See [How it works](#how-it-works).
3. **Reproduce it.** `./judge.sh` on a Mac, `./judge.sh qnx` on QNX 8.0 in QEMU. Each writes every run's full output
   and a `SCORECARD.md` to `evidence/`. The runs behind this README are in [evidence/](evidence/).
4. **Reaction time.** The simulated machine times each trip, from the first reading of 2% or more to the order that
   opens its breakers, with and without busy programs below Davy's priority: see the scorecards. Davy's budget is 310 ms.
5. **Root.** `./judge.sh security` shows, from QNX, which program may reach which as root, in a table, and what root still can do.
   The run shown in the demo video is [evidence/2026-12-15-a199c19-security](evidence/2026-12-15-a199c19-security/SECURITY_SCORECARD.md): 26 of 26 checks passed.
6. **Where it loses.** [What it cannot do](#what-it-cannot-do) lists the attacks that still beat it. They are not hidden.

## Davy never trusts a quiet sensor

**Cutting raises the question. Test gas gives the answer.**

Bag *every* sensor and they all agree that the air is clean. But cutting coal usually sets gas free. **This is Davy's
experimental idea: it checks that the readings fit what the machine is doing.** At one spot in a
Polish mine, methane [reached 0.8% while the machine cut coal, and about 0.4% while it only cleaned up](https://mdpi.com/1996-1073/14/21/6907/htm).
So if the machine is cutting and a sensor sees no extra gas, Davy cuts the power until an official has looked.

That rule holds in Davy's simulated mine, where cutting raises both readings within a second. Real mines are slower and patchier.
The Polish figures come from one spot on one shift, and compare cutting with the machine's cleaning pass. At a fixed sensor the gas
from cutting can take [up to two minutes to arrive](https://stacks.cdc.gov/view/cdc/6970), and none arrives if the sensor is upwind
of the cut. So how much the reading must rise, and how soon, would have to be measured at each real site first.

A quiet sensor is a clue, not proof: the coal may hold little gas. Only known gas shows that a sensor works. Here an
official's *reference-gas check* stands in for that: it puts simulated 2.2% gas on the simulated sensors, so it tests Davy's
logic and timing, not a real sensor's calibration. The machine will not run without a check passed in the last 24 hours, a
demonstration interval of our own. When it runs out, even mid-shift, the machine stops until an official checks again and
someone presses Start. After any lock, it needs a new one. The 2% gas limit never waits for either rule.

## The robot miner

We wrote a program that tries to cheat Davy, [core/robot.c](core/robot.c). It invents plans, keeps the ones that fool Davy longest,
changes them a little, and tries again: evolutionary search, against Davy's real safety code. It is not machine learning: nothing
is learned or kept between runs. It found holes that we had missed:

| What the robot did | What we changed |
|---|---|
| Bagged both sensors | The coal test |
| Lowered both sensors to the floor just as the gas rose, because methane floats | Air does not clear in an instant. A sudden drop locks it, and so does a drop to under 3/5 of the last reading |
| Restarted Davy every few seconds, before a covered sensor was found out | Killing Davy while the machine runs locks it |
| Froze Davy, moved the sensors, and woke it up | Any gap in the readings locks it |
| Jammed Start down, then bagged both sensors: Davy restarted the machine with nobody pressing | A press counts only after Start was let go for two seconds, now inside the tested logic |

Now it tries again on every `make test`. The test fails if any plan of up to three tricks keeps the machine cutting in dangerous gas for
more than ten seconds, if Davy ever restarts the machine with no fresh press of Start, or if a plan saved in
[core/robot_plans.txt](core/robot_plans.txt) works again. Besides the sensors, it can delay, repeat, silence or mislabel each
sensor's messages, jam Start, stop the recorder, clear the air and cut the current sensor's wire. The same robot beats a simple monitor with one trick, for as long as it likes.

Passing once proves little. `core/robot_seeds.sh` runs it with 50 seeds. In the run behind this README
([evidence/2026-12-13-1d90cf6-mac/robot-seeds.txt](evidence/2026-12-13-1d90cf6-mac/robot-seeds.txt)) no seed beat the ten-second limit with
three tricks, but the worst came within 0.1 s of it (9.9 s). With four tricks, 38 seeds in 50 kept it cutting in gas for over ten seconds, and 3 found the
four-trick defeat below, with 60 seconds or more of cutting. Bridging both breakers and replaying both sensors were found by all 50: see [What it cannot do](#what-it-cannot-do).

![For 50 seeds: no 3-trick plan beats the 10-second gate (worst 9.9 s); 4 tricks over 10 s on 38 of 50; the 4-trick defeat on 3 of 50; bridging both breakers, replaying both sensors and the coal rule switched off on 50 of 50](docs/diagrams/05-adversarial-testing.svg)

## Cheating is a fault

Davy treats cheating as a fault. A watchdog asks whether the software is alive. Davy assumes the person in charge wants it dead.

> **A demonstrator, not a safety product.** It is not certified. Never use it in a real mine. The machine is simulated.

## Status

| Part | State |
|---|---|
| Safety logic and its tests | Working |
| All programs, end to end | Working on QNX 8.0.5 (ARM, in QEMU) and on a Mac |
| Security policy (cheats 4 and 7) | Working on QNX |
| Gas, sensors and machine | Simulated in `src/rig.c`. No accuracy is claimed for any real sensor: none has been measured |
| The coal rule | Experimental. Holds in the simulated mine; not shown in a real one. Off with any other simulated sensors (`DAVY_SENSORS`), or with `DAVY_COAL=off` |
| Locks kept across a reboot | Working: a crash-safe file. Not proof against root |
| Record | A SHA-256 hash chain; `davy-record --check` finds a changed or missing line. Not proof against root |
| Release build (`RELEASE=1`) | No demonstration mode: runs the machine only with the security policy |

## Try it

You need a C compiler. `make test` also needs Node.js.

```sh
make
./davy.sh          # then open http://localhost:8077
```

`davy.sh` prints the commands. The first time, Davy has no saved locks, so it starts locked: an official resets it.
Then run the reference-gas check, or the machine will not start.

```sh
make test          # the safety logic, the robot miner, and the sensor experiment (build/coal)
make cheat         # every cheat, end to end (a few minutes)
./judge.sh         # both, and the release build, with each run's output and a scorecard in evidence/
```

To cheat it yourself with buttons, open [web/index.html](web/index.html) (3D Mine) or [web/hmi.html](web/hmi.html) (2D Safety Console) in a browser. Both pages also connect automatically to live QNX telemetry (`/status.json` & `/record`) when served by `davy-view` on port `8077`.

## The cheats

| Cheat | What Davy does | Code |
|---|---|---|
| Bag over the sensor | A second sensor disagrees. Power off | `davy_reading()` in [core/davy.c](core/davy.c) |
| Bag over both sensors | The machine is cutting, but the reading does not rise. Power off | `davy_reading()` in [core/davy.c](core/davy.c) |
| Clean air on the sensor, or move it | The reading falls faster than air can clear. Power off | `falling()` in [core/davy.c](core/davy.c) |
| Jam the sensor on one reading | A reading that is too still counts as broken. Power off | `fault()` in [core/davy.c](core/davy.c) |
| Let both sensors wear out, so that they agree on too little | An official's reference-gas check puts a known (simulated) gas on them. Each must read nearly all of it. No test, no start | `gas_test()` in [core/davy.c](core/davy.c) |
| Bridge the trip wire | A second breaker cuts the power. Before every start Davy tests each breaker alone, finds the bridged one, and locks out | `next()` in [core/davy.c](core/davy.c) |
| Jam the start button down, so the machine restarts by itself | A press counts only if the button was let go for two seconds. On QNX only the button's own program may press it | `davy_tick()` in [core/davy.c](core/davy.c) |
| Break the sensor that shows whether the machine has power, to hide a bridge | Power with no current for three seconds locks it | `fault()` in [core/davy.c](core/davy.c) |
| Kill or freeze one sensor's program | Each sensor has its own. Davy says which one went quiet. Power off | `davy_hear()` in [core/davy.c](core/davy.c) |
| Repeat, drop or forge a sensor's message | Every message is numbered, and QNX says who sent it. A wrong number locks it | `davy_hear()` in [core/davy.c](core/davy.c) |
| Freeze or kill the safety program | Power needs a fresh permit. Silence means off | [src/power.c](src/power.c) |
| Freeze or restart the power gate while the machine runs, so that the power comes back when it wakes | The breakers stay open until told off and taken through a new start check; Davy locks `interrupted`, for an official | [core/gate.h](core/gate.h) |
| Boot QNX without the security policy | Davy, the power gate and the breakers refuse to run the machine, unless whoever started Davy set `DAVY_UNGUARDED=1` for a demonstration. A release build ignores that too | `port_allowed()` in [src/port_common.c](src/port_common.c) |
| A rogue program orders the power on | The kernel refuses the connection | [policy/davy.secpol](policy/davy.secpol) |
| Hack the start button, which *is* allowed to talk to Davy, and forge orders | Davy asks the kernel who sent each message | `welcome()` in [src/port_qnx.c](src/port_qnx.c) |
| Hack the start button, and freeze Davy or fake what it reports | On QNX the button's program runs as another user, so the kernel refuses | [davy.sh](davy.sh) |
| Restart it and hope | If it died with the machine running, it comes back locked | `davy_recover()` in [core/davy.c](core/davy.c) |
| Say it never happened | Every stop is in the record, with the time, in a hash chain that shows a changed or missing line. On QNX the crew's programs cannot touch it. No record, no power |
| Reboot to clear a lock | The locks are kept in a file and read back. A missing or damaged file locks too | [src/record.c](src/record.c) |

## How it works

Each box is a separate QNX process with its own security type; the user id is in brackets. Solid arrows are messages whose
sender type the receiver checks with the kernel. Dotted arrows are shared memory, read-only for the reader.

```mermaid
flowchart LR
  subgraph SIM["Simulated: the machine, its gas, its two sensors and its breakers"]
    RIG["davy-rig · rig_t (800)"]
  end
  subgraph SAFE["Safety chain"]
    INT["davy-interlock · interlock_t (800)<br/>decides"]
    PWR["davy-power · power_t (800)<br/>power gate"]
  end
  RIG -.->|lends what it measured, read-only| S1["davy-sensor1 · sensor1_t (805)"]
  RIG -.->|lends, read-only| S2["davy-sensor2 · sensor2_t (806)"]
  S1 -->|reading| INT
  S2 -->|reading| INT
  RIG -->|current| INT
  INT -->|permit| PWR
  PWR -->|breaker orders| RIG
  PANEL["davy-ctl · panel_t (803)<br/>start button"] -->|start| INT
  PANEL -->|demo controls: gas, bag, bridge| RIG
  OFF["davy-ctl · official_t (804)<br/>reset, reference-gas check"] -->|reset, check| INT
  INT -.->|snapshot| REC["davy-record · record_t (802)<br/>the record"]
  INT -->|locks, crash-safe| KEPT[("saved locks<br/>file, user 800 only")]
  REC -->|hash-chained lines| LOG[("record file<br/>user 802 only")]
  REC -->|still writing| INT
  INT -.->|snapshot| VIEW["davy-view · view_t (801)<br/>read-only screen"]
  RIG -.->|snapshot| VIEW
  VIEW --> WEB["browser page"]
  CHEAT["a rogue program"] --x|refused by the kernel| PWR
```

The same wiring with each channel's message, priority and user, as in [policy/davy.secpol](policy/davy.secpol):

![Davy's seven QNX processes, their security types, user ids and priorities, and the channels the policy allows between them](docs/diagrams/01-system-architecture.svg)

### What happens to every reading

![The ten checks each reading goes through, every 100 ms. The direct gas shutdown at 2% depends on no other check; the coal rule is experimental](docs/diagrams/03-safety-decision-flow.svg)

### Getting the power back

![Davy's states from LOCKED through the reference-gas test and the two breaker checks to RUN, and the power gate's one-second lease](docs/diagrams/04-power-gate-recovery.svg)


- **Off is the default.** Power needs a permit less than a second old. Both breakers open without one.
- **The interlock never waits.** It only receives and sends QNX pulses, so a stuck program cannot hold it up.
- **Old messages are worthless.** Every message carries the time it was made, so a backlog cannot turn the power on. Ages are counted round the clock's wrap, so this still works after 99 days of uptime.
- **Once off, off until a new start check.** If the power gate or the breakers miss their orders for longer than a
  permit lasts (frozen, starved of time, killed, restarted), they open and stay open, whatever arrives next, until told
  "off" and taken through the start check again, one breaker at a time
  ([core/gate.h](core/gate.h)). And if the breakers open under Davy while it runs, Davy locks (`interrupted`), so an
  official must look first. A program waking up cannot bring the power back.
- **Two sensors, two programs.** If one dies, freezes or repeats itself, Davy locks, and says which. On QNX neither can speak for the other.
- **The 2% limit waits for nobody.** Either sensor's message stops the machine at once, before the other one reports.
- **It believes the bad news.** Broken gas sensors usually miss gas and hardly ever invent it. So Davy obeys whichever
  sensor reads higher, and stops if the two differ for three seconds.
- **Very thick gas locks it.** Common methane sensors burn a little gas, which takes oxygen, so in very thick gas
  they read low. After any reading of 5% or more, Davy stays off until someone resets it.
- **A known gas, before anything runs.** Two worn-out sensors still move and still agree, so nothing else here finds
  them. An official puts 2.2% methane on both. Each must read [at least 90% of it](https://stacks.cdc.gov/view/cdc/6882)
  within 30 seconds of noticing it, and no more than 110%, which is our choice, or Davy locks. The power stays off during the test. A pass lasts 24 hours, which is our choice; then the machine stops. The record
  keeps when it was done, what each sensor read and how long it took. It says "official", because Davy does not know the person's name.
- **Cheating needs an official.** The crew may restart after ordinary gas. After cheating, broken equipment or very
  thick gas, it takes a reset and a new gas test. On QNX, the start button's program can do neither.
- **Locks outlast a reboot.** The interlock keeps its locks in a file, written to a new file, synced, then renamed over
  the old, so a power cut half way leaves the old one. After a reboot it reads them back. A missing, damaged or
  unknown file means nobody knows what was locked, so Davy locks (`no_state`) until an official looks. If it cannot save
  them, the machine stops. The last reference-gas check is not kept: QNX's clock restarts at boot, so after a reboot
  the check must be done again.
- **The record is a hash chain.** Each line carries a number and the first 16 hex digits of a SHA-256 over the line
  before's and its own. `davy-record --check FILE` says whether it is whole and prints the last number and hash, for an
  official to write down somewhere else. A recorder that starts on a broken record writes `BROKEN` into it.
- **The screen cannot act.** It reads shared memory and nothing else. Kill it and the machine keeps running.
- **Never half a snapshot.** Copying a struct out of shared memory is many reads, and a plain copy caught half of an update
  131,733 times in one test run. The screen, the record and a restarted interlock now copy whole snapshots, or know they
  did not (a seqlock). An interlock that died half way through writing assumes it was running, and locks.
- **The policy file is the wiring diagram.** It lists which programs may talk to which, and the kernel refuses the rest, even as root.
  QNX compiles each wire into the `channel_connect` ability, limited to the types at the other end, and gives a typed
  program no other privileged ability. `./judge.sh security` asks QNX itself, with `davy-probe`, running as root under each
  type: each reaches only its own wires, and none can change its type, signal Davy, change user, or win back any of
  this by asking for `able_priv` (QNX answers "EOK" to that, and changes nothing: the policy locks the abilities).
- **Davy does not stop at the policy.** The start button must talk to Davy, so the policy lets it. We hacked it and it kept
  the machine running in 3% methane. Now every permit, order, reading and reset is checked: the receiver asks the kernel
  which program sent it, and drops it if it is the wrong one. A root program outside the policy is refused in the same way.

### Root under each type

![Root as visitor_t is refused everywhere; root as one of Davy's types reaches only its own wires; root with no type is not limited by the policy](docs/diagrams/02-qnx-security.svg)

![Matrix of which Davy program root can reach under each security type, measured by davy-probe on QNX: only interlock_t reaches the power gate and only power_t reaches the rig's breakers](docs/diagrams/06-qnx-permission-matrix.svg)

## What has been shown, and what has not

| Shown | Not shown |
|---|---|
| Davy's programs run on a real QNX 8.0.5 kernel, in QEMU, with the security policy loaded and without it | Any run on target hardware |
| Every cheat in `davy.sh` is caught, end to end, on QNX and on a Mac | Any real gas, sensor, breaker or machine |
| The browser copy makes the same decisions as the C code, step for step | That the coal rule works in a real mine: the one mine dataset we tried says it does not, at fixed sensors |
| No plan of up to three robot tricks keeps the machine cutting in gas for over ten seconds, over 50 seeds | Tamper resistance: bridging both breakers, replaying both sensors, and root all beat it |
| Gas over 2% opens the breakers within 310 ms on QNX in QEMU, also with busy programs below Davy's priority: worst 207 ms in 48 trips ([evidence/2026-12-13-1d90cf6-qnx](evidence/2026-12-13-1d90cf6-qnx/SCORECARD.md)) | Reaction time on hardware: QEMU's is guest time |
| As root under any of Davy's types, a program reaches only its own wires, and cannot change type, signal Davy or change user, even after asking for `able_priv` (`./judge.sh security`: 26 checks; `./davy.sh cheat` with the policy runs the same 18 wiring and escalation checks) | Root with no type: QNX's own services and the login shell. They can do all of it |
| The robot reaches every fault Davy can report, including a failed reference-gas check | Any robot trick against the saved locks or the record file: it models the logic, not the disk |
| With simulated sensors other than the ideal ones, the coal rule locks honest shifts, and is switched off (`build/coal`) | How any real sensor behaves |

![Trip times from gas over 2% to both breakers open, 8 trips per row: Mac idle and busy, QNX without the policy, with it, and the release build. Every QNX trip is under 210 ms against a 310 ms budget, in QEMU guest time](docs/diagrams/03-reaction-time.svg)

## What it cannot do

- **Someone who wires around both breakers.** Davy can report it but cannot stop it.
- **Four well-timed tricks.** Bag each sensor, then lower each to the floor, all timed to within a few seconds of the gas
  rising. The robot found this. Closing it made Davy stop for honest reasons too often, and people cheat alarms that
  cry wolf. Gas from a bottle, fed to both sensors in the right amount, would also work.
- **Believable readings played back.** Replay ten seconds of each sensor's own honest readings over and over, and Davy runs on.
  Numbering and time stamps stop old *messages*, not a sensor fed old *gas*. Only a second kind of sensor, or a test gas Davy releases at
  a time nobody knows, could tell. The robot finds this with two tricks.
- **News up to a second late.** Davy accepts readings up to one second old, so a sensor program can lag 0.9 s without a fault.
  The robot uses it to gain about 0.3 s.
- **Two bags, for a few seconds.** Bagged at the worst moment, both sensors take up to nine simulated seconds to be found out.
- **A seam with almost no gas.** Then cutting coal would not raise the reading, and Davy would not run. How much it must rise has to be set
  for each mine, as does how clean its air can ever get. Davy waits five
  seconds for the rise, which suits the simulation. In the Polish mine it seems to have taken about ten minutes.
- **False alarms.** A bottle that leaves the sensors reading under 0.25%, air that clears very quickly, or a start before it has finished clearing, also locks Davy.
- **Destroying the record.** Someone with root access can delete it. The machine stops, but the old lines are gone.
  Root can also rewrite it and its whole hash chain, since no secret key is kept, and a key on the same computer would
  not stop root. Lines cut off the end show only against a number and hash written down elsewhere.
- **A hacked screen running as root.** QNX's policy stops it freezing the recorder, writing to its memory or faking its
  "still writing" message, which Davy checks came from the recorder's own type. But typed or not, root can open files, so it
  could change or delete the record itself.
- **A sensor that wears out between checks.** Davy finds out at the next reference-gas check, up to a day later. Until then
  the worn sensor is believed.
- **A dishonest gas test.** Davy knows what the sensors read, not what was in the bottle. Gas just strong enough would make
  worn-out sensors pass. Gas so strong that a sensor reads over 110% fails the test. It also cannot see a sensor that is slow to notice the gas at all, only one that is slow after that.
- **A sensor switched on in thick gas.** The 5% lock needs to see the gas rise, and such a sensor may never show it.
  The second sensor helps only if it is of another kind.
- **Who presses reset.** On QNX only the official's program may send one, but nothing checks who runs it.
- **An old copy of the saved locks.** The file outlasts a reboot and a damaged one is caught, but root, or a program
  running as the interlock's user, could put back an older good copy with fewer locks. A counter that only goes up,
  kept in hardware, would catch that; software alone cannot. Deleting it only locks the machine until an official looks.
- **Two truly separate sensors.** The programs are separate, but one simulated machine makes both readings and numbers them.
  Real sensors would number their own.
- **Real sensors.** They [take 10 to 33 seconds to respond](https://cdc.gov/niosh/publications/numbered/2010-141.html), and
  two in different places differ honestly. Many show only 0.1% steps, so they can sit on one reading for minutes, which
  Davy would call stuck. Davy's three seconds and half a percent suit the simulation, and would need tuning on real ones.
  `build/coal` shows it with simulated sensors: ones that show whole 0.1% steps are called stuck in every honest shift,
  and ones as slow as IEC 60079-29-1 allows (90% in 30 s) make the coal rule lock every honest shift, and pass the
  reference-gas check only just. They also trip on 2% about ten seconds after the gas gets there: the sensor's delay, not Davy's.
- **A hacked sensor program.** Each sensor's program has its own user and type, so it cannot freeze Davy's other programs
  or change what they publish. It can still lie about its own gas. Davy notices one liar that disagrees with the other
  sensor, not two that agree.
- **Both sensors lowered during a fast surge of gas.** A lowered sensor reads about 2/5 of the gas. If the gas jumps by
  0.2% or more in the very reading it is lowered, the reading barely falls, and Davy runs on. The simulated gas never
  rises that fast, but real gas can. Lowering it when the gas was low used to slip through too, until Davy also counted
  a drop to under 3/5 of the last reading as a fall.
- **The interlock, the power gate and the machine share one user.** QNX refuses pulses between users, and they talk in
  pulses, so if one of them were hacked it could freeze the others, or write the interlock's saved locks (both tried
  on QNX with the policy, as the machine's user: they work; the crew's user is refused). Freezing the interlock turns
  the power off and locks it. Freezing the power gate used to turn the power off only until it thawed; now Davy locks
  `interrupted` and the power stays off until an official resets it and a new start check passes. Separate users were
  tried on QNX (`POWER_UID`, `RIG_UID` in davy.sh, and the `connection` right for the three types): freezing each
  other and writing the saved locks are then refused, the policy's wires still confine every type, and all checks
  pass. They are not the default, because they do not stop the one thing that matters most: a hacked power gate that
  follows the start check still turns the power on (tried, with `davy-cheat sequence`), as the machine's own program
  could. Only a second, independent way to open a breaker would.
- **A root program that QNX has given no type.** The policy keeps every typed program, even as root, away from Davy's
  wires, signals and memory, though not its files, nor the status the interlock publishes for the screen, which it could make
  show the wrong thing (Davy decides on its own copy). It does not hold back QNX's own services or its console. It cannot forge Davy's messages, but it can start a program *as* one of Davy's types, and then it
  can. A real product would give everything a type.
- **Without the security policy,** nothing checks who sent what. So Davy, the power gate and the breakers refuse to run the
  machine. To try Davy anyway, set `DAVY_UNGUARDED=1`, as `./davy.sh` does on a Mac, which has no policy. Then any program
  can order the power on, and Davy says so: the interlock prints a warning, the screen shows a red banner, and
  `davy-ctl status` reports `guarded=0`. This stops a policy that someone forgot to load, not root: root can set the variable too.
  A release build (`make RELEASE=1`, or `RELEASE=1 qnx/run.sh`) has no demonstration mode at all: it ignores the variable.

## Run it on QNX

On a Mac with Docker, QEMU and QNX SDP 8.0 in `~/qnx800` (including its QEMU and virtio block drivers):

```sh
qnx/image.sh                    # build a bootable QNX disk with the security policy in it
qnx/boot.sh                     # start QNX. Leave it running
POLICY=1 qnx/run.sh cheat       # in another terminal: every cheat, on QNX
./judge.sh qnx                  # or all of it, without the policy and then with it, into evidence/ (needs a fresh boot)
./judge.sh security             # then: who may reach what as root, from QNX itself, into evidence/.../SECURITY_SCORECARD.md
```

Without `POLICY=1`, Davy will not run the machine on QNX. `qnx/run.sh cheat` checks that, then tries the rest without a policy.
`DAVY_UNGUARDED=1 qnx/run.sh` runs the demonstration without one.

`make qnx` does just the compiling. `qnx/linux.sh` runs QNX's Linux tools in Docker. `qnx/ssh.sh` logs in.

## What we read

- [Royal Commission on the Pike River Coal Mine Tragedy, volume 2, chapter 10](https://pikeriver.royalcommission.govt.nz/vwluResources/Final-Report-Vol2-Ch10/$file/Vol2-Chapter10-only.pdf): how gas sensors were cheated, and what happened to the reports.
- [NIOSH, Handbook for Methane Control in Mining](https://stacks.cdc.gov/view/cdc/6882): believe the instrument that shows gas, and test it with a known one.
- [NIOSH, Guidelines for the Control and Monitoring of Methane Gas](https://cdc.gov/niosh/publications/numbered/2010-141.html): how slow real sensors are.
- [Vovna and others, 2024](https://doi.org/10.1155/2024/1880839): interference with a sensor showed up in 15 to 20 seconds, about the time its reading takes to settle. Our simulated bag sinks at that pace.
- [Kleinhans and others, 2025](https://ro.uow.edu.au/ndownloader/files/54875240): sensors with 65 to 95% of their holes blocked answered more slowly, and catalytic ones read less than the gas.
- [NIOSH, Guidelines for the Prediction and Control of Methane Emissions on Longwalls, 2008](https://stacks.cdc.gov/view/cdc/6970): how long methane from cutting takes to reach a fixed sensor.
- [Dziurzyński and others, 2021](https://mdpi.com/1996-1073/14/21/6907/htm): how much methane rises while a machine cuts coal.
- [Chang and Chang, 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10682022/): neighbouring sensors give a covered one away.
- [IFA, Stop Defeating](https://www.dguv.de/ifa/%3B/stopp-manipulation/index-2.jsp): experts think a quarter of all machines have a safeguard tampered with.
- McPherson, *Subsurface Ventilation Engineering*: why methane sensors read low in very thick gas.

## How this was made

We used AI assistants (Anthropic's Claude, through Claude Code) while writing the code, tests, documentation and diagrams,
and to edit the demo video. The video's narration is a synthetic voice made with ElevenLabs; there is no music, and every
clip shows our own software. The numbers in this README do not come from the assistants: each comes from a run kept in
[evidence/](evidence/), and `./judge.sh` reproduces it.

## Licence

Apache-2.0. See [LICENSE](LICENSE).
