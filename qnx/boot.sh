#!/bin/bash
# [IMAGE=DIR] qnx/boot.sh   boot the QNX disk in QEMU (from build/image, or DIR); Ctrl-C stops it. Log in with qnx/ssh.sh,
# or on its console with: nc -U build/image/console
# The raw disk, not its .vmdk: QEMU adds a line to that 512-byte file on every boot until it breaks.
cd "$(dirname "$0")/.." && cd "${IMAGE:-build/image}" || exit 1
exec qemu-system-aarch64 -machine virt -cpu cortex-a57 -smp 2 -accel tcg -m 1G \
    -drive file=output/disk-qemu,format=raw,if=none,id=d0 -device virtio-blk-device,drive=d0 \
    -netdev user,id=n0,hostfwd=tcp:127.0.0.1:2222-:22 -device virtio-net-device,netdev=n0 \
    -object rng-random,filename=/dev/urandom,id=r0 -device virtio-rng-device,rng=r0 \
    -nographic -monitor none -kernel output/ifs.bin \
    -chardev socket,id=c0,path=console,server=on,wait=off,logfile=output/serial.log -serial chardev:c0
