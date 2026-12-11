#!/bin/bash
# qnx/image.sh [mkqnximage options]   build the QNX disk that QEMU boots, in build/image
cd "$(dirname "$0")/.." || exit 1
mkdir -p build/image
[ -f build/image-key ] || ssh-keygen -q -t ed25519 -N '' -C davy -f build/image-key || exit 1
# LC_ALL=C: mkqnximage joins its option files in C sort order.
qnx/linux.sh env LC_ALL=C sh -c 'cd build/image && exec mkqnximage --type=qemu --arch=aarch64le \
    --hostname=davy --clean --build --noprompt --force --sshd-pregen=no --ssh-ident=/davy/build/image-key.pub --policy=/davy/policy/davy.secpol "$@"' - "$@"
