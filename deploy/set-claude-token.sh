#!/usr/bin/env bash
# Gives the creature its Claude login. Run as root on the Pi (install.sh puts it at
# /usr/local/sbin/set-claude-token):
#
#   sudo set-claude-token
#
# Asks for a token from `claude setup-token` (run that on any computer signed in to Claude) and
# keeps it in /etc/creature.env, readable by root only. The token is never shown or logged.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
read -rsp "Claude token from 'claude setup-token': " token; echo
[[ -n $token ]] || { echo "no token given" >&2; exit 1; }
[[ -f /etc/creature.env ]] || install -m 0600 -o root -g root /dev/null /etc/creature.env
chmod 0600 /etc/creature.env; chown root:root /etc/creature.env
tmp=$(mktemp /etc/.creature.env.XXXXXX)
{ grep -v '^CLAUDE_CODE_OAUTH_TOKEN=' /etc/creature.env || true; printf 'CLAUDE_CODE_OAUTH_TOKEN=%s\n' "$token"; } > "$tmp"
unset token
chmod 0600 "$tmp"; mv "$tmp" /etc/creature.env
# a running creature picks it up on its next start
systemctl try-restart creature.service || true
echo "Claude token saved. Setup checks it within ten minutes."
