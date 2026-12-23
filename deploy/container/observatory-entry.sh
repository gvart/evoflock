#!/usr/bin/env bash
# Starts the observatory's five processes; when any one stops, the container stops and compose restarts it.
set -euo pipefail
[[ -n ${WEB_PASSWORD_HASH:-} ]] || { echo "WEB_PASSWORD_HASH is not set (see compose.yaml)" >&2; exit 1; }
nft -f /opt/keeper/deploy/firewall.nft
install -d -m 0750 -o keeper -g keeper "$KEEPER_DATA" "$KEEPER_DATA/creatures" "$KEEPER_DATA/board" "$KEEPER_DATA/backups"
install -d -m 0700 -o keeper -g keeper "$KEEPER_DATA/tls" "$KEEPER_DATA/agent"
install -d -m 0750 -o creature -g creature "$CREATURE_DATA"
install -d -m 0750 -o root -g keeper "$LIVES_DIR" "$KEEPER_DATA/engine"
install -d -m 0755 "$CREATURES_DIR" /run/keeper
install -d -m 0700 "$CREATURES_ENV_DIR"
# the models' keys, in the keeper's volume so they outlive this container; only root and the relay read them
install -d -m 0750 -o root -g keeper-relay "$(dirname "$MODEL_KEYS")"
[[ -e $MODEL_KEYS ]] || echo '{}' > "$MODEL_KEYS"
chown root:keeper-relay "$MODEL_KEYS"; chmod 0640 "$MODEL_KEYS"
keeper() { runuser -u keeper -- "$@"; }
# in the keeper's group, as its unit has it: what the helper writes for the others is read through the group
setpriv --regid=keeper --keep-groups node /opt/keeper/src/main-helper.ts &
keeper node /opt/keeper/src/main-recorder.ts &
keeper node /opt/keeper/src/main-board.ts &
setpriv --reuid=keeper-relay --regid=keeper --groups=keeper,keeper-relay --no-new-privs node /opt/keeper/src/main-relay.ts &
keeper node /opt/keeper/src/main-web.ts &
wait -n
