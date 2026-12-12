#!/bin/bash
# [POLICY=1 | DAVY_UNGUARDED=1] qnx/run.sh [cheat]   compile Davy, copy it to the QNX that qnx/boot.sh started, and run it there.
# With POLICY=1 it first loads the security policy that qnx/image.sh built in. Only a reboot unloads it.
cd "$(dirname "$0")/.." || exit 1
qnx/linux.sh make -s qnx || exit 1
tar cf - davy.sh build/qnx/davy-* web -C "${QNX_SDP:-$HOME/qnx800}/target/qnx/aarch64le/bin" secpolpush |
    qnx/ssh.sh 'mkdir -p /data/davy && cd /data/davy && tar xof -' || exit 1
LOAD=
[ "$POLICY" ] && LOAD='secpol -Q | grep -q immutable || ./secpolpush || exit 1; export POLICY=1;'
[ "$DAVY_UNGUARDED" ] && LOAD="$LOAD export DAVY_UNGUARDED=1;" # a demonstration without the policy
exec qnx/ssh.sh "cd /data/davy || exit 1; $LOAD sh davy.sh $1"
