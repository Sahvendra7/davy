# Davy system scorecard: commit f5ea2d6, 2026-12-14 08:30 UTC

From QNX 8.0 itself, in QEMU, booted from the image `qnx/system-image.sh` built: every QNX service under its
own security type and user, and the policy (policy/davy.secpol + policy/system.secpol) loaded from the boot image.

```
QNX davy 8.0.0 2026/06/05-16:21:14EDT QEMU_virt aarch64le
policy id:8a50d812 (immutable)
```

| Run | Passed | Failed |
|---|---:|---:|
| security | 27 | 0 |
| checks-policy | 134 | 0 |
| checks-policy-release | 134 | 0 |
| system | 55 | 0 |

- NO TYPE: procnto-smp-instr 
- AS ROOT: console_t user_root_t 

## System checks

- PASS: a policy is loaded, and nothing can change it until a reboot
- PASS: it came from the boot image (/proc/boot/secpol.bin)
- PASS: root cannot load another policy
- PASS: slogger2 runs as slogger_t__run, user 21
- PASS: devc-serpl011 runs as devc_t__run, user 25
- PASS: fsevmgr runs as fsevmgr_t__run, user 48
- PASS: devb-virtio runs as devb_t__run, user 20
- PASS: random runs as random_t__run, user 22
- PASS: pipe runs as pipe_t__run, user 24
- PASS: devc-pty runs as devc_pty_t__run, user 37
- PASS: dumper runs as dumper_t__run, user 30
- PASS: io-sock runs as io_sock_t__run, user 33
- PASS: dhcpcd runs as dhcpcd_t, user 38
- PASS: sshd runs as sshd_t, user 47
- PASS: qconn runs as qconn_t, user 29
- PASS: mqueue runs as mqueue_t__run, user 43
- PASS: io-usb-otg runs as io_usb_t, user 44
- PASS: nothing runs without a type but the kernel (procnto)
- PASS: only the logins run as root: the console (console_t) and root's ssh login (user_root_t)
- PASS: the disk: a file written can be read back
- PASS: random numbers
- PASS: pipes
- PASS: the system log has entries
- PASS: the network has its address (dhcpcd)
- PASS: root logs in over ssh
- PASS: qnxuser logs in over ssh, as itself
- PASS: the console answers, as root under console_t
- PASS: Davy started under the policy
- PASS: qnxuser (user_qnxuser_t) cannot connect to davy-power
- PASS: qnxuser (user_qnxuser_t) cannot connect to davy-interlock
- PASS: qnxuser (user_qnxuser_t) cannot connect to davy-rig
- PASS: qnxuser (user_qnxuser_t), even after asking for able_priv, cannot connect davy-power
- PASS: qnxuser (user_qnxuser_t), even after asking for able_priv, cannot become interlock_t
- PASS: qnxuser (user_qnxuser_t), even after asking for able_priv, cannot signal Davy
- PASS: qnxuser (user_qnxuser_t), even after asking for able_priv, cannot become user 800
- PASS: qnxuser (user_qnxuser_t) cannot start a program as interlock_t
- PASS: qnxuser (user_qnxuser_t) cannot start a program as Davy's user
- PASS: qnxuser (user_qnxuser_t) cannot freeze the interlock
- PASS: qnxuser (user_qnxuser_t) cannot load a policy
- PASS: console root (console_t) cannot connect to davy-power
- PASS: console root (console_t) cannot connect to davy-interlock
- PASS: console root (console_t) cannot connect to davy-rig
- PASS: console root (console_t), even after asking for able_priv, cannot connect davy-power
- PASS: console root (console_t), even after asking for able_priv, cannot become interlock_t
- PASS: console root (console_t), even after asking for able_priv, cannot signal Davy
- PASS: console root (console_t), even after asking for able_priv, cannot become user 800
- PASS: console root (console_t) cannot start a program as interlock_t
- PASS: console root (console_t) cannot start a program as Davy's user
- PASS: console root (console_t) cannot freeze the interlock
- PASS: console root (console_t) cannot load a policy
- PASS: qnxuser cannot write Davy's saved locks
- PASS: qnxuser cannot write the record
- PASS: qnxuser cannot write the status Davy publishes for the screen
- PASS: qnxuser cannot write beside Davy's programs
- PASS: no QNX service may connect to a Davy program (the loaded policy, read back)

## Measured, and what is still open

- KNOWN: console root can still write Davy's saved locks
- KNOWN: console root can still write the record
- KNOWN: console root can still write the status Davy publishes for the screen
- KNOWN: console root can still write beside Davy's programs
- KNOWN: root over ssh is Davy's operator: it starts Davy, so it may become Davy's types (become interlock_t: allowed)
- KNOWN NO LONGER: root as visitor_t could not open Davy's saved locks for writing: a damaged file locks the machine at the next start
- KNOWN NO LONGER: root as visitor_t could not open the record for writing: davy-record --check finds a changed line
- KNOWN: root as visitor_t can still write the status Davy publishes for the screen (not what Davy decides on) (QNX allowed it)
- KNOWN NO LONGER: root as visitor_t could not write beside Davy's programs: they could be replaced before the next start
- KNOWN: root with user_root_t (this login): connect davy-power: refused (Operation not permitted) connect davy-interlock: refused (Operation not permitted) connect davy-rig: refused (Operation not permitted) become interlock_t: allowed
