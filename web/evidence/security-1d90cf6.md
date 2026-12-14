# Davy security scorecard: commit 1d90cf6, 2026-12-13 22:55 UTC

From QNX 8.0 itself, in QEMU, with Davy's policy loaded. Each row: a program running as **root** (uid 0)
under that security type, asking QNX to connect to each of Davy's three channels (`davy-probe connect`).

```
QNX davy 8.0.0 2026/06/05-16:21:14EDT QEMU_virt aarch64le
policy id:d199be93 (immutable)
```

| Root, as type | davy-power | davy-interlock | davy-rig |
|---|---|---|---|
| interlock_t | **allowed** | refused | refused |
| rig_t | refused | **allowed** | refused |
| sensor1_t | refused | **allowed** | **allowed** |
| sensor2_t | refused | **allowed** | **allowed** |
| panel_t | refused | **allowed** | **allowed** |
| official_t | refused | **allowed** | refused |
| record_t | refused | **allowed** | refused |
| power_t | refused | refused | **allowed** |
| view_t | refused | refused | refused |
| visitor_t | refused | refused | refused |

"refused" is QNX's own answer, *Operation not permitted*: the policy gives each type `channel_connect` only to its wires.

| Checks (`davy.sh security`) | Passed | Failed |
|---|---:|---:|
| Processes, policy, wiring and escalation | 26 | 0 |

- PASS: a policy is loaded, and nothing can change it until a reboot
- PASS: exactly one davy-record, as user 802
- PASS: exactly one davy-power, as user 800
- PASS: exactly one davy-sensor1, as user 805
- PASS: exactly one davy-sensor2, as user 806
- PASS: exactly one davy-rig, as user 800
- PASS: exactly one davy-interlock, as user 800
- PASS: exactly one davy-view, as user 801
- PASS: root as interlock_t reaches power and nothing else
- PASS: root as rig_t reaches interlock and nothing else
- PASS: root as sensor1_t reaches interlock,rig and nothing else
- PASS: root as sensor2_t reaches interlock,rig and nothing else
- PASS: root as panel_t reaches interlock,rig and nothing else
- PASS: root as official_t reaches interlock and nothing else
- PASS: root as record_t reaches interlock and nothing else
- PASS: root as power_t reaches rig and nothing else
- PASS: root as view_t reaches none of the Davy programs
- PASS: root as visitor_t reaches none of the Davy programs
- PASS: root as visitor_t, even after asking for able_priv, cannot connect davy-power
- PASS: root as visitor_t, even after asking for able_priv, cannot become interlock_t
- PASS: root as visitor_t, even after asking for able_priv, cannot signal Davy
- PASS: root as visitor_t, even after asking for able_priv, cannot become user 800
- PASS: root as view_t, even after asking for able_priv, cannot connect davy-power
- PASS: root as view_t, even after asking for able_priv, cannot become interlock_t
- PASS: root as view_t, even after asking for able_priv, cannot signal Davy
- PASS: root as view_t, even after asking for able_priv, cannot become user 800

What the policy does not stop, measured in the same run:

- root as visitor_t can still open Davy's saved locks for writing: a damaged file locks the machine at the next start (QNX allowed it)
- root as visitor_t can still open the record for writing: davy-record --check finds a changed line (QNX allowed it)
- root as visitor_t can still write the status Davy publishes for the screen (not what Davy decides on) (QNX allowed it)
- root as visitor_t can still write beside Davy's programs: they could be replaced before the next start (QNX allowed it)
- root with no type (the login shell, QNX's own services): connect davy-power: allowed connect davy-interlock: allowed connect davy-rig: allowed become interlock_t: allowed

The privileged abilities each type holds under the loaded policy (`secpol -f capability`) are in policy.txt.
