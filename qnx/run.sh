#!/bin/bash
# [POLICY=1 | DAVY_UNGUARDED=1] [RELEASE=1] qnx/run.sh [cheat]   compile Davy, copy it to the QNX that qnx/boot.sh started, and run it there.
# With POLICY=1 it first loads the security policy that qnx/image.sh built in. Only a reboot unloads it.
cd "$(dirname "$0")/.." || exit 1
qnx/linux.sh make -s qnx ${RELEASE:+RELEASE=1} || exit 1 # RELEASE=1: the build with no demonstration mode
tar cf - davy.sh build/qnx${RELEASE:+-release}/davy-* web -C "${QNX_SDP:-$HOME/qnx800}/target/qnx/aarch64le/bin" secpolpush |
    qnx/ssh.sh 'mkdir -p /data/davy && cd /data/davy && tar xof -' || exit 1
LOAD=
[ "$POLICY" ] && LOAD='secpol -Q | grep -q immutable || ./secpolpush || exit 1; export POLICY=1;'
[ "$DAVY_UNGUARDED" ] && LOAD="$LOAD export DAVY_UNGUARDED=1;" # a demonstration without the policy
[ "$RELEASE" ] && LOAD="$LOAD export RELEASE=1;"
[ "$DAVY_SENSORS" ] && LOAD="$LOAD export DAVY_SENSORS=$DAVY_SENSORS;" # simulated sensor profile, core/model.h
[ "$DAVY_COAL" ] && LOAD="$LOAD export DAVY_COAL=$DAVY_COAL;"
[ "$POWER_UID" ] && LOAD="$LOAD export POWER_UID=$POWER_UID;" # separate users, for measuring only
[ "$RIG_UID" ] && LOAD="$LOAD export RIG_UID=$RIG_UID;"
if [ -z "$1" ]; then
    PORT=${PORT:-8077}
    exec env SSH_FWD="-L 127.0.0.1:$PORT:127.0.0.1:$PORT" qnx/ssh.sh "cd /data/davy || exit 1; $LOAD PORT=$PORT sh davy.sh"
fi
exec qnx/ssh.sh "cd /data/davy || exit 1; $LOAD sh davy.sh $1"
