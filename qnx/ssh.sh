#!/bin/bash
# [AS=USER] qnx/ssh.sh [COMMAND]   log in to the QNX that qnx/boot.sh started, as root or USER
# The guest makes a new host key at every rebuild and only listens on this machine, so it is not checked.
exec ssh -q -p 2222 -i "$(dirname "$0")/../build/image-key" -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=8 \
    -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null "${AS:-root}"@127.0.0.1 "$@"
