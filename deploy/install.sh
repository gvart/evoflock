#!/usr/bin/env bash
# Sets up a machine. Run as root on it, from the folder push.sh copied over. One of three modes:
#
#   sudo bash <stage>/deploy/install.sh [--all-in-one]   # the default: observatory, board and a creature with a desktop
#   sudo bash <stage>/deploy/install.sh --observatory    # headless: observatory, board and a local creature slot, no desktop
#   sudo bash <stage>/deploy/install.sh --host-agent --pair <code> --observatory http://<observatory>:8080 [--url https://<this host>:8444]
#
# --headless: a host agent that leaves the desktop of this machine alone (the observatory mode always does).
#
# --dry-run prints the plan (mode, units installed, enabled, disabled, desktop) and changes nothing.
#
# --pair: this machine holds creatures for another machine's observatory. No observatory or board here;
# keeper-agent shows its creatures to that observatory over mutual TLS once paired with the code from
# App settings > Environments (valid 10 minutes, once; asked for if --pair has none). get.sh --join does all of this by itself.
#
# <stage> holds deploy/, keeper/ and engine.bundle. Safe to run again: it never touches an
# existing brain.db or events.db, never replaces an existing engine repo (updates go through
# update-engine.sh), and leaves creature.service disabled.
set -euo pipefail

mode='' agent=0 observatory='' code='' agent_url='' dry=0 headless=0
set_mode() { [[ -z $mode || $mode == "$1" ]] || { echo "choose one of --all-in-one, --observatory, --host-agent" >&2; exit 2; }; mode=$1; }
while (( $# )); do
  case $1 in
    --all-in-one) set_mode all-in-one ;;
    --pair) set_mode host-agent; if [[ ${2:-} != --* && -n ${2:-} ]]; then code=$2; shift; fi ;;
    --host-agent) set_mode host-agent ;;
    # with a URL after it, the observatory a host agent pairs with; alone, the observatory mode
    --observatory) if [[ ${2:-} == http://* || ${2:-} == https://* ]]; then observatory=$2; shift; else set_mode observatory; fi ;;
    --dry-run) dry=1 ;;
    --headless) headless=1 ;;
    --url) agent_url=${2:?}; shift ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
  shift
done
mode=${mode:-all-in-one}
[[ $mode == host-agent ]] && agent=1
if (( agent )); then
  [[ $observatory == http://* || $observatory == https://* ]] || { echo "--host-agent needs --observatory http://<observatory>:8080" >&2; exit 2; }
elif [[ -n $observatory ]]; then
  echo "--observatory <url> is for --host-agent; --observatory alone is the headless observatory" >&2; exit 2
fi
# a creature on this machine has a desktop; only the headless observatory has none
desktop=yes; if [[ $mode == observatory ]] || (( headless )); then desktop=no; fi
units=(creature keeper-recorder keeper-helper keeper-web keeper-sensors keeper-board keeper-relay keeper-agent)
if (( agent )); then enable=(keeper-helper keeper-recorder keeper-sensors keeper-relay keeper-agent); disable=(keeper-web keeper-board)
else enable=(keeper-helper keeper-recorder keeper-sensors keeper-relay keeper-web keeper-board); disable=(keeper-agent); fi
if (( dry )); then
  printf 'mode: %s\ninstall: %s\nenable: %s\ndisable: %s\ndesktop: %s\n' "$mode" "${units[*]}" "${enable[*]}" "${disable[*]}" "$desktop"
  exit 0
fi
[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
if (( agent )); then
  # from-app.sh gives it at the end, when it is needed: it is good for ten minutes only
  [[ -n $code || -n ${CODE_FD:-} ]] || { read -rsp "Pairing code (App settings > Environments): " code; echo; }
  [[ -n $agent_url ]] || agent_url=${APP_AGENT_URL:-"https://$(hostname -I | awk '{print $1}'):8444"}
fi
stage=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
[[ -f "$stage/engine.bundle" && -d "$stage/keeper/src" ]] || { echo "missing $stage/engine.bundle or $stage/keeper/src" >&2; exit 1; }
cd /   # a home that only its owner may read stops git and npm, which run as other users
export PATH=/usr/sbin:/usr/bin:/sbin:/bin:$PATH   # the Node of node.sh before any other

say() { printf '\n== %s\n' "$*"; }
as_creature() { runuser -u creature -- env HOME=/home/creature "$@"; }
put() { # mode owner:group path, content on stdin
  local tmp; tmp=$(mktemp); cat > "$tmp"
  install -m "$1" -o "${2%:*}" -g "${2#*:}" "$tmp" "$3"; rm -f "$tmp"
}

say "packages"
export DEBIAN_FRONTEND=noninteractive
bash "$stage/deploy/apt-free.sh"
apt-get update -q || echo "Not every source of programs on this computer answered as it should. It goes on with the others." >&2
apt-get install -y -q ca-certificates curl git rsync sqlite3 sudo
[[ $desktop == yes ]] && apt-get install -y -q grim
if [[ $desktop == yes ]] && ! dpkg -s chromium >/dev/null 2>&1 && ! dpkg -s chromium-browser >/dev/null 2>&1; then
  apt-get install -y -q chromium || apt-get install -y -q chromium-browser
fi
bash "$stage/deploy/node.sh"

say "users"
id creature >/dev/null 2>&1 || useradd --create-home --shell /bin/bash creature
for grp in video render input audio; do if getent group "$grp" >/dev/null; then usermod -aG "$grp" creature; fi; done
id keeper >/dev/null 2>&1 || useradd --system --user-group --home-dir /nonexistent --shell /usr/sbin/nologin keeper
usermod -aG creature keeper   # read access to the creature's data folder
creature_uid=$(id -u creature)

write_sudoers() { # name content
  local tmp; tmp=$(mktemp)
  printf '%s\n' "$2" > "$tmp"
  visudo -cqf "$tmp" || { rm -f "$tmp"; echo "bad sudoers for $1" >&2; exit 1; }
  install -m 0440 -o root -g root "$tmp" "/etc/sudoers.d/$1"; rm -f "$tmp"
}
# laid aside while something is switched off for it on the Safety page: the helper puts it back
[[ -e /etc/creatures/creature-sudoers ]] || write_sudoers 010-creature 'creature ALL=(ALL) NOPASSWD: ALL'
if [[ $desktop == yes ]]; then
# Exactly one command: grim, as the creature, into the drop folder, keeping only the two
# variables grim needs to find the creature's Wayland session.
write_sudoers 020-keeper-shot 'Defaults:keeper env_keep += "XDG_RUNTIME_DIR WAYLAND_DISPLAY"
keeper ALL=(creature) NOPASSWD: /usr/bin/grim ^/var/lib/keeper-shot-drop/[0-9]+\.png$'
fi

say "folders"
install -d -m 0750 -o creature -g creature /var/lib/creature /home/creature/home
install -d -m 0750 -o keeper -g keeper /var/lib/keeper /var/lib/keeper/screenshots /var/lib/keeper/backups
# ended lives, read-only, readable by keeper; the latest engine bundle each new creature is born from
install -d -m 0750 -o root -g keeper /var/lib/creature-lives /var/lib/keeper/engine
install -m 0640 -o root -g keeper "$stage/engine.bundle" /var/lib/keeper/engine/engine.bundle
# Outside /var/lib/keeper (0750), so grim running as the creature can write into it.
install -d -m 2770 -o keeper -g creature /var/lib/keeper-shot-drop
# The working folder lives outside the data folder. Written once, never overwritten.
if [[ ! -e /var/lib/creature/config.json ]]; then
  printf '{"homeDir":"/home/creature/home"}\n' | as_creature tee /var/lib/creature/config.json >/dev/null
fi
for f in /var/lib/creature/brain.db /var/lib/keeper/events.db; do
  [[ -e $f ]] && echo "kept existing $f"
done

say "claude code"
if [[ ! -x /home/creature/.local/bin/claude ]]; then
  # fetched whole before it runs; a lost connection gets three tries
  for i in 1 2 3; do
    as_creature timeout 1200 bash -c 'set -o pipefail; s=$(curl -fsSL --connect-timeout 20 --max-time 120 https://claude.ai/install.sh) && bash -c "$s"' && [[ -x /home/creature/.local/bin/claude ]] && break
    [[ $i != 3 ]] || { echo "Claude Code could not be fetched from claude.ai. Is this computer online? Run this again, and it goes on from here." >&2; exit 1; }
    sleep $((i * 5))
  done
fi
as_creature /home/creature/.local/bin/claude --version

say "engine"
if [[ -d /home/creature/engine/.git ]]; then
  echo "engine repo exists; leaving it alone (use update-engine.sh)"
else
  install -m 0644 "$stage/engine.bundle" /tmp/engine.bundle
  as_creature git clone -q -b main /tmp/engine.bundle /home/creature/engine
  as_creature git -C /home/creature/engine fetch -q --tags /tmp/engine.bundle
  # the bundle brings the tag of its very first version along: it falls back to the one it is installed with
  as_creature git -C /home/creature/engine tag -f last-good
  as_creature git -C /home/creature/engine remote remove origin
  rm -f /tmp/engine.bundle
fi
# behind the firewall it cannot fetch anything; what it has was installed before
[[ -e /etc/creatures/creature-sudoers && -d /home/creature/engine/node_modules ]] || for i in 1 2 3; do
  # one lost connection among some hundred ends npm
  (cd /home/creature/engine && as_creature timeout 900 npm ci --omit=dev --no-audit --no-fund) && break
  [[ $i != 3 ]] || { echo "The packages that an agent runs on could not be fetched from registry.npmjs.org. Is this computer online? Run this again, and it goes on from here." >&2; exit 1; }
  sleep $((i * 5))
done

say "keeper code"
install -d -m 0750 -o root -g keeper /opt/keeper
rsync -a --delete --chown=root:keeper --chmod=D0750,F0640 \
  --exclude node_modules/ --exclude test/ --exclude test-results/ \
  "$stage/keeper/" /opt/keeper/
# what takes Evoflock off this computer again, for the page's "Erase this house" (the helper runs it as root)
[[ ! -f "$stage/deploy/remove.sh" ]] || install -m 0700 -o root -g root "$stage/deploy/remove.sh" /opt/keeper/remove.sh

say "settings"
put 0640 root:keeper /etc/keeper.env <<EOF
CREATURE_DATA=/var/lib/creature
KEEPER_DATA=/var/lib/keeper
ENGINE_DIR=/home/creature/engine
HELPER_SOCKET=/run/keeper/helper.sock
CREATURE_HOME=/home/creature
EVOFLOCK_PLACE=${EVOFLOCK_PLACE:-system}
${APP_BOARD_PORT:+BOARD_FED_PORT=$APP_BOARD_PORT}
${APP_AROUND_HOST:+AROUND_HOST=$APP_AROUND_HOST}
EOF
put 0640 root:keeper /etc/keeper-recorder.env <<EOF
SHOT_DROP=/var/lib/keeper-shot-drop
XDG_RUNTIME_DIR=/run/user/$creature_uid
WAYLAND_DISPLAY=wayland-0
SCREENSHOTS=$([[ $desktop == yes ]] && echo on || echo off)
EOF

# Claude is connected from the observatory's setup (or Settings); the helper keeps the login here
[[ -f /etc/creature.env ]] || install -m 0600 -o root -g root /dev/null /etc/creature.env
chmod 0600 /etc/creature.env; chown root:root /etc/creature.env

if (( agent )); then
  put 0640 root:keeper /etc/keeper-agent.env <<EOF
AGENT_HOST=0.0.0.0
AGENT_PORT=8444
EOF
elif ! grep -qs '^WEB_PASSWORD_HASH=scrypt\$' /etc/keeper-web.env; then
  # from-app.sh brings the hash along: nobody is there to be asked
  hash=${APP_PASSWORD_HASH:-}
  if [[ -z $hash ]]; then
  read -rsp "Observatory password: " pw1; echo
  read -rsp "Again: " pw2; echo
  [[ -n $pw1 && $pw1 == "$pw2" ]] || { echo "passwords empty or different" >&2; exit 1; }
  hash=$(printf '%s' "$pw1" | node --input-type=module -e '
    import { hashPassword } from "/opt/keeper/src/web.ts"
    let pw = ""; for await (const c of process.stdin) pw += c
    console.log(hashPassword(pw))')
  unset pw1 pw2
  fi
  put 0640 root:keeper /etc/keeper-web.env <<EOF
WEB_PASSWORD_HASH=$hash
WEB_HOST=${APP_WEB_HOST:-0.0.0.0}
WEB_PORT=8080
EOF
fi

if [[ $desktop == yes ]]; then
say "desktop autologin and kiosk"
install -d -m 0755 /etc/lightdm/lightdm.conf.d
put 0644 root:root /etc/lightdm/lightdm.conf.d/50-creature-autologin.conf <<EOF
[Seat:*]
autologin-user=creature
EOF
# lightdm.conf is read after conf.d, so an autologin user set there (Raspberry Pi OS sets the
# first user) would win. Point it at creature too.
if [[ -f /etc/lightdm/lightdm.conf ]]; then
  sed -i 's/^autologin-user=.*/autologin-user=creature/' /etc/lightdm/lightdm.conf
fi
chromium_bin=$(command -v chromium || command -v chromium-browser)
as_creature install -d -m 0755 /home/creature/.config/autostart
sed "s|@CHROMIUM@|$chromium_bin|" "$stage/deploy/kiosk/creature-face.desktop.in" \
  | as_creature tee /home/creature/.config/autostart/creature-face.desktop >/dev/null
fi

say "host"
bash "$stage/deploy/upgrade-host.sh" "$stage"

say "services"
# the relay cannot read /opt/keeper: it gets a copy of the few files it runs
install -d -m 0750 -o root -g keeper-relay /opt/keeper-relay
install -m 0640 -o root -g keeper-relay "$stage/keeper/src/"{main-relay,relay,formats,format-common,format-responses,format-gemini,format-messages,models,money,spend,till,seal,connection-asks,connection-call,connection-kinds,connection-store,access-rules,connection-uses,connection-tools,doors,due-again,tool-folder,tool-browser,tool-kit,tool-mail,tool-calendar,tool-mcp,tool-youtube,tool-buffer,tool-bluesky,tool-github,github-app,grants,service-keys,github-git,github-words,github-news,google-sign,held-files,file-types,wire,imap,smtp,mime,ical,bounds,claude-way,far,extension,extension-ask,extension-read,extension-reads,look-rules,github-person}.ts "$stage/keeper/package.json" /opt/keeper-relay/
for u in creature keeper-recorder keeper-helper keeper-web keeper-sensors keeper-board keeper-relay keeper-agent; do
  install -m 0644 "$stage/deploy/systemd/$u.service" "/etc/systemd/system/$u.service"
done
install -m 0750 -o root -g root "$stage/deploy/update-engine.sh" /usr/local/sbin/update-engine
install -m 0750 -o root -g root "$stage/deploy/birth-check.sh" /usr/local/sbin/birth-check
rm -f /usr/local/sbin/set-claude-token
systemctl daemon-reload
if (( agent )); then
  # a person at a terminal sees the question, the desktop app waits for the line before it
  [[ -z ${CODE_FD:-} ]] || { say "code"; IFS= read -rp "Code from App settings, Environments in the other house: " code <&"$CODE_FD"; }
  # pair: the code goes on stdin (printf is a builtin), never on a command line
  printf '%s\n' "$code" | runuser -u keeper -- env KEEPER_DATA=/var/lib/keeper CREATURE_DATA=/var/lib/creature \
    node /opt/keeper/src/main-agent.ts pair --observatory "$observatory" --url "$agent_url" --name "${APP_AGENT_NAME:-$(hostname)}"
  unset code
fi
systemctl disable --now "${disable[@]}" 2>/dev/null || true
systemctl enable --now "${enable[@]}"
systemctl restart "${enable[@]}"

say "done"
scale=$(node -e 'try { console.log(JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).utilizationScale ?? "") } catch { console.log("") }' /var/lib/creature/config.json)
if [[ $scale != 1 && $scale != 100 ]]; then
  echo "NOTE: utilizationScale is not set in /var/lib/creature/config.json. A creature that signed in with a plan then tells the scale from the readings (docs/pi-setup.md step 6). Creatures with other models do not need it."
fi
[[ -x /opt/pi/node_modules/.bin/pi ]] || echo "WARNING: Pi, the program for most models, could not be downloaded. Run this again to get it; everything else works."
cat <<EOF
Everything is installed. creature.service is left as it was (disabled on a first install).
A model is connected and a creature is woken from the observatory, never from here.

EOF
if (( agent )); then
  echo "This host is paired with $observatory; its creatures are looked after from there."
else
  echo "Open http://$(hostname -I | awk '{print $1}'):8080 to finish setup."
fi
