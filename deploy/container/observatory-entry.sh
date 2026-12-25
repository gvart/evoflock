#!/usr/bin/env bash
# Starts the observatory's four processes; when any one stops, the container stops and compose restarts it.
# With "relay" it is the container of the relay: that one process, alone in its group. With "agent" its creatures belong to a
# house elsewhere, and "pair <house> <address of this one> <name>" joins that, with the code on stdin.
set -euo pipefail
if [[ ${1:-} == relay ]]; then
  install -d -m 0700 -o keeper-relay -g keeper-relay /var/lib/keeper-relay
  umask 0077
  exec setpriv --reuid=keeper-relay --regid=keeper-relay --clear-groups --no-new-privs env -i PATH="$PATH" RELAY_HOST="$RELAY_HOST" RELAY_PORT="$RELAY_PORT" node /opt/keeper/src/main-relay.ts
fi
agent=''; case ${1:-} in agent|pair) agent=1 ;; esac
[[ -n $agent || -n ${WEB_PASSWORD_HASH:-} ]] || { echo "WEB_PASSWORD_HASH is not set (see compose.yaml)" >&2; exit 1; }
# a file of the system's, and a zone to node, which tells every time here
if [[ -z ${TZ:-} || ! -f /usr/share/zoneinfo/$TZ ]] || ! node -e 'new Intl.DateTimeFormat("en", { timeZone: process.argv[1] })' -- "$TZ" 2>/dev/null; then
  echo "TZ in observatory.env is \"${TZ:-}\", which is no time zone: every time shown is UTC, and creatures are born with it" >&2
  unset TZ
fi
if [[ ${1:-} == pair ]]; then
  exec runuser -u keeper -- node /opt/keeper/src/main-agent.ts pair --observatory "$2" --url "$3" --name "$4"
fi
nft -f /opt/keeper/deploy/firewall.nft
# the file of a whole house that waits to be unpacked, if there is one, before anything opens what is here
setpriv --regid=keeper --keep-groups node /opt/keeper/src/main-move-in.ts || echo "a house could not move in" >&2
# before anything below gives a top folder its owner of today
observatory-ids
install -d -m 0750 -o keeper -g keeper "$KEEPER_DATA" "$KEEPER_DATA/creatures" "$KEEPER_DATA/board" "$KEEPER_DATA/backups"
install -d -m 0700 -o keeper -g keeper "$KEEPER_DATA/tls" "$KEEPER_DATA/agent"
[[ -e $CREATURE_DATA/brain.db ]] || install -d -m 0750 -o creature -g creature "$CREATURE_DATA"
install -d -m 0750 -o root -g keeper "$LIVES_DIR" "$KEEPER_DATA/engine"
install -d -m 0755 "$CREATURES_DIR" /run/keeper
install -d -m 0700 "$CREATURES_ENV_DIR"
# the models and their keys, written by the helper: only root and the relay read them
install -d -m 0750 -o root -g keeper-relay /etc/creature-models
chgrp -R keeper-relay /etc/creature-models
# the accounts set up once for all creatures, encrypted: only the helper reads them
install -d -m 0700 -o root -g root /etc/creature-accounts
# the connections, encrypted, which the relay reads and uses; and apart from both, the keys to them
install -d -m 0750 -o root -g keeper-relay /etc/creature-connections /etc/creature-keys
for f in /etc/creature-connections/* /etc/creature-keys/connections.key; do [[ ! -e $f ]] || chgrp keeper-relay "$f"; done
# the helper once ran in root's group here, and left files (the board's tokens) the keeper could not read
find "$KEEPER_DATA" "$LIVES_DIR" -xdev -user root -group root -exec chgrp -h keeper {} +
keeper() { runuser -u keeper -- "$@"; }
# one from before the container was stopped answers nobody
rm -f /run/keeper/helper.sock
# in the keeper's group, as its unit has it: the others use its socket and read what it writes through that group
setpriv --regid=keeper --keep-groups node /opt/keeper/src/main-helper.ts &
keeper node /opt/keeper/src/main-recorder.ts &
if [[ -n $agent ]]; then
  keeper node /opt/keeper/src/main-agent.ts &
else
  keeper node /opt/keeper/src/main-board.ts &
  # a page that is there before the helper could not do what it is asked. Without a helper for a minute it comes all the same, and says so
  for _ in $(seq 200); do [[ ! -S /run/keeper/helper.sock ]] || break; sleep 0.3; done
  keeper node /opt/keeper/src/main-web.ts &
fi
wait -n
