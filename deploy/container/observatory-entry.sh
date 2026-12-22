#!/usr/bin/env bash
# Starts the observatory's four processes; when any one stops, the container stops and compose restarts it.
set -euo pipefail
[[ -n ${WEB_PASSWORD_HASH:-} ]] || { echo "WEB_PASSWORD_HASH is not set (see compose.yaml)" >&2; exit 1; }
nft -f /opt/keeper/deploy/firewall.nft
install -d -m 0750 -o keeper -g keeper "$KEEPER_DATA" "$KEEPER_DATA/creatures" "$KEEPER_DATA/board" "$KEEPER_DATA/backups"
install -d -m 0700 -o keeper -g keeper "$KEEPER_DATA/tls" "$KEEPER_DATA/agent"
install -d -m 0750 -o creature -g creature "$CREATURE_DATA"
install -d -m 0750 -o root -g keeper "$LIVES_DIR" "$KEEPER_DATA/engine"
install -d -m 0755 "$CREATURES_DIR" /run/keeper
install -d -m 0700 "$CREATURES_ENV_DIR"
keeper() { runuser -u keeper -- "$@"; }
node /opt/keeper/src/main-helper.ts &
keeper node /opt/keeper/src/main-recorder.ts &
keeper node /opt/keeper/src/main-board.ts &
keeper node /opt/keeper/src/main-web.ts &
wait -n
