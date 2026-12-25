#!/usr/bin/env bash
# Puts Evoflock into the small Linux that the app keeps on a Mac (desktop/src/linux.ts), or brings it up to date there. As root:
#   bash in-linux.sh <stage> <port of its boards>     # on stdin: the password's hash, the app key's hash
set -euo pipefail
stage=$1 boards=$2
bash "$stage/deploy/from-app.sh" "$stage" observatory local
# after it, so that both are there: where paired computers reach the boards, and where a model on the Mac itself is
put() { grep -v "^$2=" "$1" > "$1.new" || true; echo "$2=$3" >> "$1.new"; chown root:keeper "$1.new"; chmod 0640 "$1.new"; mv "$1.new" "$1"; }
put /etc/keeper.env BOARD_FED_PORT "$boards"
put /etc/keeper-web.env AROUND_HOST host.lima.internal
systemctl restart keeper-board keeper-web
rm -rf "$stage"
echo "== in-linux done"
