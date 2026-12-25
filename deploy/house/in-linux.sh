#!/usr/bin/env bash
# Puts Evoflock into a small Linux that the app keeps on a Mac (desktop/src/linux.ts), or brings it up to date there. As root:
#   bash in-linux.sh <stage> house <port of its boards>                  # on stdin: the password's hash, the app key's hash
#   bash in-linux.sh <stage> join <house> <address of this place> <name> # writes "== code", then on stdin: the pairing code
#   bash in-linux.sh <stage> update                                      # one that joined a house
set -euo pipefail
stage=$1 what=$2
# where a model on the Mac itself is
export EVOFLOCK_PLACE=linux-vm APP_AROUND_HOST=host.lima.internal
# nothing is connected to its serial line, and a login that waits there would be started again every ten seconds
systemctl mask --now --quiet serial-getty@ttyS0.service || true
# its clock is the Mac's from the first moment. Waiting for a time server would hold up its start for five minutes on a Mac that
# is offline, and Lima gives up before that
systemctl mask --now --quiet systemd-time-wait-sync.service || true
case $what in
  # where paired computers reach the boards
  house) APP_BOARD_PORT=$3 bash "$stage/deploy/from-app.sh" "$stage" observatory local ;;
  join) APP_AGENT_URL=$4 APP_AGENT_NAME=$5 bash "$stage/deploy/from-app.sh" "$stage" host-agent "$3" ;;
  update) bash "$stage/deploy/from-app.sh" "$stage" update ;;
  *) echo "house, join or update" >&2; exit 2 ;;
esac
rm -rf "$stage"
# without it nobody here can think with a model of the person's own; what is there already is not made again
image=$(podman image inspect --format '{{index .Labels "creature.sum"}}' localhost/creature 2>/dev/null || true)
[[ -x /opt/pi/node_modules/.bin/pi && $image != *-without ]] || { echo "REFUSED: One part could not be fetched. Is this Mac on the internet? Press Try again." >&2; exit 3; }
echo "== in-linux done"
