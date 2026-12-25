#!/usr/bin/env bash
# Puts Evoflock into the small Linux that the app keeps on a Mac (desktop/src/linux.ts), or brings it up to date there. As root:
#   bash in-linux.sh <stage> <port of its boards>     # on stdin: the password's hash, the app key's hash
set -euo pipefail
stage=$1
# where paired computers reach the boards, and where a model on the Mac itself is
export EVOFLOCK_PLACE=linux-vm APP_BOARD_PORT=$2 APP_AROUND_HOST=host.lima.internal
# nothing is connected to its serial line, and a login that waits there would be started again every ten seconds
systemctl mask --now --quiet serial-getty@ttyS0.service || true
bash "$stage/deploy/from-app.sh" "$stage" observatory local
rm -rf "$stage"
echo "== in-linux done"
