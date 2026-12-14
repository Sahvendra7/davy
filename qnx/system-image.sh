#!/bin/bash
# qnx/system-image.sh [develop|secure]   build the QNX disk with QNX's own services each under its own type and user,
# from policy/davy.secpol and policy/system.secpol. develop: QNX's secpolgenerate watches and writes down what
# each type uses (/dev/secpolgenerate/policy). secure: the policy is in the boot image and nothing else is allowed.
cd "$(dirname "$0")/.." || exit 1
mkdir -p build/image/local/snippets && cp qnx/system-snippets/* build/image/local/snippets/ && cat policy/davy.secpol policy/system.secpol > build/system.secpol || exit 1
exec qnx/image.sh --secpol="${1:-secure}" --policy=/davy/build/system.secpol
