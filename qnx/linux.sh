#!/bin/bash
# qnx/linux.sh COMMAND...   run a command with QNX's Linux tools, from the davy folder
# It sees only QNX (read-only), its licence files and this folder.
cd "$(dirname "$0")/.." || exit 1
docker image inspect davy-qnx >/dev/null 2>&1 ||
    docker build -q --platform linux/amd64 -t davy-qnx qnx >/dev/null || exit 1
exec docker run --rm --platform linux/amd64 -u "$(id -u):$(id -g)" \
    -v "${QNX_SDP:-$HOME/qnx800}":/qnx800:ro -v "$HOME/.qnx/license":/home/dev/.qnx/license -v "$PWD":/davy \
    davy-qnx bash -c 'source /qnx800/qnxsdp-env.sh >/dev/null; exec "$@"' - "$@"
