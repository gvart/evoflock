#!/usr/bin/env bash
# Updates the observatory code on the Pi. Run as root on the Pi, from the folder push.sh
# copied over (it holds keeper/):
#
#   sudo bash <stage>/deploy/update-keeper.sh <stage>
#
# Same copy to /opt/keeper as install.sh (same owner and modes), then restarts the keeper
# services and records an owner-update note. Touches nothing in /var/lib/creature.
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
[[ $# -eq 1 ]] || { echo "usage: $0 <stage>" >&2; exit 2; }
stage=$(realpath "$1")
[[ -d "$stage/keeper/src" ]] || { echo "missing $stage/keeper/src" >&2; exit 1; }

# Noted before anything changes, so what the update does on the host is expected on Said vs did.
note_ts=/opt/keeper/src/note.ts
[[ -f $note_ts ]] || note_ts=$stage/keeper/src/note.ts
runuser -u keeper -- env KEEPER_DATA=/var/lib/keeper node "$note_ts" owner-update "keeper update" || echo "no owner-update recorded" >&2

install -d -m 0750 -o root -g keeper /opt/keeper
rsync -a --delete --chown=root:keeper --chmod=D0750,F0640 \
  --exclude node_modules/ --exclude test/ --exclude test-results/ \
  "$stage/keeper/" /opt/keeper/
# what takes Evoflock off this computer again, for the page's "Erase this house" (the helper runs it as root)
[[ ! -f "$stage/deploy/remove.sh" ]] || install -m 0700 -o root -g root "$stage/deploy/remove.sh" /opt/keeper/remove.sh
# the relay cannot read /opt/keeper: it gets a copy of the few files it runs (its account comes with upgrade-host.sh)
if id keeper-relay >/dev/null 2>&1; then
  install -d -m 0750 -o root -g keeper-relay /opt/keeper-relay
  install -m 0640 -o root -g keeper-relay "$stage/keeper/src/"{main-relay,relay,formats,format-common,format-responses,format-gemini,format-messages,models,money,spend,till,seal,connection-asks,connection-call,connection-kinds,connection-store,access-rules,connection-uses,connection-tools,doors,due-again,tool-folder,tool-browser,tool-kit,tool-mail,tool-calendar,tool-mcp,tool-youtube,tool-buffer,tool-bluesky,tool-github,github-app,grants,service-keys,github-git,github-words,github-news,google-sign,held-files,file-types,wire,imap,smtp,mime,ical,bounds,claude-way,far,extension,extension-ask,extension-read,extension-reads,look-rules,github-person}.ts "$stage/keeper/package.json" /opt/keeper-relay/
fi
# the life cycle: ended lives, and the engine bundle each new creature is born from
install -d -m 0750 -o root -g keeper /var/lib/creature-lives /var/lib/keeper/engine
rm -f /usr/local/sbin/set-claude-token
# The helper adopts the creature living now as life 1 when it starts (once).
units=(keeper-recorder keeper-helper)
# A host agent (installed with --host-agent) runs the agent in place of the observatory and its board.
if [[ -f /etc/keeper-agent.env ]]; then extra=(keeper-sensors keeper-relay keeper-agent); else extra=(keeper-sensors keeper-relay keeper-board); units+=(keeper-web); fi
# Enabled here, not in upgrade-host.sh, so a reboot after a failed update never starts it on old code.
for u in "${extra[@]}"; do
  if [[ -f /etc/systemd/system/$u.service ]]; then
    systemctl enable "$u"
    units+=("$u")
  fi
done
systemctl restart "${units[@]}"
runuser -u keeper -- env KEEPER_DATA=/var/lib/keeper node /opt/keeper/src/note.ts owner-update "keeper update"
# all of it is here and runs: an upgrade that was asked for in the page is done, also one that failed before (upgrade.ts)
rm -f /var/lib/keeper/upgrade.json
echo "keeper updated"
