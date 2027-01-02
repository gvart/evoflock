#!/usr/bin/env bash
# Brings the Pi's host setup up to this stage. Run as root on the Pi, from the folder push.sh
# copied over (install.sh and push.sh call it):
#
#   sudo bash <stage>/deploy/upgrade-host.sh <stage>
#
# Idempotent: files are only rewritten when their content changes, users and folders are only
# created when missing, and the mirror's authorized_keys is never overwritten.
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
[[ $# -eq 1 ]] || { echo "usage: $0 <stage>" >&2; exit 2; }
stage=$(realpath "$1")
[[ -d "$stage/deploy/systemd" && -f "$stage/keeper/src/note.ts" ]] || { echo "missing $stage/deploy/systemd or $stage/keeper/src/note.ts" >&2; exit 1; }
id keeper >/dev/null 2>&1 || { echo "user keeper is missing; run install.sh" >&2; exit 1; }
id creature >/dev/null 2>&1 || { echo "user creature is missing; run install.sh" >&2; exit 1; }

say() { printf '\n== %s\n' "$*"; }
missing=() # what could not be downloaded: said again at the end
# Noted before anything changes (packages, units, firewall), so it is expected on Said vs did. Again at the end,
# for a first install, whose events.db is made then.
if [[ -f /var/lib/keeper/events.db ]]; then
  runuser -u keeper -- env KEEPER_DATA=/var/lib/keeper node "$stage/keeper/src/note.ts" owner-update "host upgrade" || echo "no owner-update recorded" >&2
fi
changed=0
put() { # mode owner:group path, content on stdin; writes only when the content or mode differs
  local tmp; tmp=$(mktemp); cat > "$tmp"
  if [[ -f $3 ]] && cmp -s "$tmp" "$3" && [[ $(stat -c '%a %U:%G' "$3") == "${1#0} $2" ]]; then
    rm -f "$tmp"; return 1
  fi
  install -m "$1" -o "${2%:*}" -g "${2#*:}" "$tmp" "$3"; rm -f "$tmp"
  echo "wrote $3"; changed=1
}

# The creature must never read the keeper's data through the group.
if [[ " $(id -nG creature) " == *' keeper '* ]]; then
  echo "creature is in group keeper; remove it (gpasswd -d creature keeper) and run again" >&2; exit 1
fi

say "units"
for u in creature keeper-recorder keeper-helper keeper-web keeper-sensors keeper-board keeper-relay keeper-agent; do
  put 0644 root:root "/etc/systemd/system/$u.service" < "$stage/deploy/systemd/$u.service" || true
done
# The session folder of the desktop user, by its real uid (%U in a system unit would be root's).
install -d -m 0755 /etc/systemd/system/creature.service.d
put 0644 root:root /etc/systemd/system/creature.service.d/session.conf <<EOF || true
[Service]
Environment=XDG_RUNTIME_DIR=/run/user/$(id -u creature)
EOF

say "time sync wait"
install -d -m 0755 /etc/systemd/system/systemd-time-wait-sync.service.d
put 0644 root:root /etc/systemd/system/systemd-time-wait-sync.service.d/timeout.conf <<EOF || true
[Service]
TimeoutStartSec=300
EOF
if (( changed )); then systemctl daemon-reload; fi
# keeper-sensors is enabled by update-keeper.sh, once /opt/keeper holds the code it runs.
# Newer Ubuntus keep the time with chrony, which has a unit of its own to wait for it.
for wait in systemd-time-wait-sync chrony-wait; do
  if systemctl enable "$wait" 2>/dev/null; then echo "$wait waits for the time"; break; fi
done

say "keeper env"
# The helper writes the creature's face and accounts under this folder. Added once, never changed.
if ! grep -q '^CREATURE_HOME=' /etc/keeper.env; then
  echo 'CREATURE_HOME=/home/creature' >> /etc/keeper.env
  echo "added CREATURE_HOME to /etc/keeper.env"
fi

say "mirror account"
id keeper-mirror >/dev/null 2>&1 \
  || useradd --system --no-create-home --home-dir /nonexistent --shell /bin/sh --gid keeper keeper-mirror
install -d -m 0755 -o root -g root /etc/keeper-mirror
[[ -e /etc/keeper-mirror/authorized_keys ]] || install -m 0644 -o root -g root /dev/null /etc/keeper-mirror/authorized_keys
install -d -m 2770 -o keeper -g keeper /var/lib/keeper/mirror
put 0755 root:root /usr/local/sbin/keeper-mirror-send <<'EOF' || true
#!/bin/sh
KEEPER_DATA=/var/lib/keeper exec /usr/bin/node /opt/keeper/src/mirror-send.ts
EOF

say "relay account"
# Alone in its group. The models, who was given which, and their keys: written by the helper, read by the relay only.
id keeper-relay >/dev/null 2>&1 \
  || useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin keeper-relay
install -d -m 0750 -o root -g keeper-relay /etc/creature-models

say "accounts for creatures"
# Those set up once for all of them, encrypted: written and read by the helper only.
install -d -m 0700 -o root -g root /etc/creature-accounts

say "connections"
# Encrypted; written by the helper, read by the relay, which uses them for the creatures. The keys to these files and to
# the accounts lie apart from them; the relay's group can read only its own.
install -d -m 0750 -o root -g keeper-relay /etc/creature-connections
install -d -m 0750 -o root -g keeper-relay /etc/creature-keys

say "test account"
# Runs the test of a model, and can read none of ours.
id keeper-probe >/dev/null 2>&1 \
  || useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin keeper-probe

say "program for other models"
# What a creature thinks with when it is not Claude, for creature 1 and for the test of a model. Creatures in containers
# have it in their image. Without it everything else works, so a failed download is no reason to stop.
# A run that was stopped may have left a half download, or the old one set aside.
[[ -e /opt/pi || ! -e /opt/pi.old ]] || mv /opt/pi.old /opt/pi
rm -rf /opt/pi.?????? /opt/pi.old
# Installed from a lockfile, which stays beside it: another one there means that something in it changed.
if ! cmp -s "$stage/deploy/container/pi/package-lock.json" /opt/pi/package-lock.json || [[ ! -x /opt/pi/node_modules/.bin/pi ]]; then
  new=$(mktemp -d /opt/pi.XXXXXX)
  cp "$stage/deploy/container/pi/"{package,package-lock}.json "$new"
  # one lost connection among some hundred ends npm, so it gets three tries
  got=''
  for i in 1 2 3; do
    timeout 900 npm ci --prefix "$new" --ignore-scripts --omit=dev --no-audit --no-fund && { got=1; break; }
    [[ $i == 3 ]] || sleep $((i * 5))
  done
  if [[ -n $got && -x $new/node_modules/.bin/pi ]]; then
    chmod -R a+rX "$new"
    [[ ! -e /opt/pi ]] || mv /opt/pi /opt/pi.old
    mv "$new" /opt/pi || true
  fi
  if [[ -e $new ]]; then
    rm -rf "$new"
    [[ -e /opt/pi || ! -e /opt/pi.old ]] || mv /opt/pi.old /opt/pi
    echo "Pi, the program for most models, could not be downloaded or put in place; going on as it was" >&2
    missing+=("on this host")
  fi
  rm -rf /opt/pi.old
fi

say "sshd"
# PermitUserEnvironment is not allowed inside Match; its global default (no) applies.
conf=/etc/ssh/sshd_config.d/50-keeper-mirror.conf
install -d -m 0755 /etc/ssh/sshd_config.d
if put 0644 root:root "$conf" <<'EOF'
Match User keeper-mirror
  AuthorizedKeysFile /etc/keeper-mirror/authorized_keys
  ForceCommand /usr/local/sbin/keeper-mirror-send
  AuthenticationMethods publickey
  PermitTTY no
  AllowTcpForwarding no
  AllowAgentForwarding no
  X11Forwarding no
  PermitTunnel no
EOF
then
  # a computer that nobody logs in to from elsewhere may have no sshd; the file waits for one
  if command -v sshd >/dev/null; then
    install -d -m 0755 /run/sshd   # not there until somebody logged in, where sshd starts only then (Ubuntu)
    if ! sshd -t; then rm -f "$conf"; echo "sshd -t failed; removed $conf" >&2; exit 1; fi
    systemctl try-reload-or-restart ssh
  fi
fi

say "creatures in containers"
# Rootful podman runs them; each gets its own uid (60000+id), network and folders. Installed once.
pkgs=()
for p in podman catatonit nftables openssl; do dpkg -s "$p" >/dev/null 2>&1 || pkgs+=("$p"); done
if (( ${#pkgs[@]} )); then bash "$stage/deploy/apt-free.sh"; apt-get update -q || true; DEBIAN_FRONTEND=noninteractive apt-get install -y -q "${pkgs[@]}"; fi
install -d -m 0755 -o root -g root /var/lib/creatures
install -d -m 0700 -o root -g root /etc/creatures
install -d -m 0750 -o keeper -g keeper /var/lib/keeper/creatures /var/lib/keeper/board
# certificates: the observatory's CA and its own (or, on a host agent, its pairing)
install -d -m 0700 -o keeper -g keeper /var/lib/keeper/tls /var/lib/keeper/agent
fw=0
if nft -c -f "$stage/deploy/container/firewall.nft"; then
  put 0644 root:root /etc/creatures/firewall.nft < "$stage/deploy/container/firewall.nft" && fw=1
else
  echo "the new firewall rules do not load here; the ones from before stay" >&2
fi
put 0644 root:root /etc/systemd/system/creatures-firewall.service < "$stage/deploy/systemd/creatures-firewall.service" && { systemctl daemon-reload; fw=1; }
systemctl enable creatures-firewall.service
if (( fw )) || ! systemctl is-active --quiet creatures-firewall.service; then systemctl reload-or-restart creatures-firewall.service; fi

say "creature image"
# built here from the Containerfile and the lockfile; rebuilt only when one changes, or when the last build was not whole
sum=$(cat "$stage/deploy/container/Containerfile" "$stage/deploy/container/pi/"* | sha256sum | cut -c1-16)
if [[ $(podman image inspect --format '{{index .Labels "creature.sum"}}' localhost/creature 2>/dev/null || true) != "$sum" ]]; then
  echo "building the creature image (this takes a while)"
  # with a limit: a download that stands still would keep it here for ever. The whole installation takes 5 to 20 minutes,
  # and the Mac app ends it after 60, so a second try still fits in
  build_image() { # label value, further options
    timeout --kill-after=30 30m podman build -q --label "creature.sum=$1" "${@:2}" -t localhost/creature -f "$stage/deploy/container/Containerfile" "$stage/deploy/container"
  }
  # a second time for a connection that was lost for a moment or stood still: what was built before that is kept
  if ! build_image "$sum" && ! { sleep 5; build_image "$sum"; }; then
    missing+=("in the creature image")
    if podman image exists localhost/creature; then
      echo "the creature image could not be built; it stays as it was" >&2
    else
      echo "the creature image could not be built; trying without Pi, the program for most models" >&2
      build_image "$sum-without" --build-arg PI=no
    fi
  fi
fi

say "memory limit"
# The 2 GB limit needs the memory controller, which Pi OS turns off. Turned on at the next boot; until then the
# helper runs creatures without a memory limit and says so in its log.
cmdline=/boot/firmware/cmdline.txt
if [[ -f $cmdline ]] && ! grep -qw 'cgroup_enable=memory' "$cmdline"; then
  cp "$cmdline" "$cmdline.bak-creatures"
  sed -i '1 s/$/ cgroup_enable=memory cgroup_memory=1/' "$cmdline"
  echo "added cgroup_enable=memory to $cmdline (backup: $cmdline.bak-creatures)"
fi
if ! grep -qw memory /sys/fs/cgroup/cgroup.controllers 2>/dev/null; then
  echo "NOTE: the memory controller is off until a reboot; creatures in containers run without a 2 GB limit until then"
fi

say "note"
runuser -u keeper -- env KEEPER_DATA=/var/lib/keeper node "$stage/keeper/src/note.ts" owner-update "host upgrade"

say "event log access"
# After the note, so a fresh events.db exists. The mirror account (group keeper) reads it, and
# a read-only WAL reader needs to read the -wal and -shm files too. The group never gets write access, and nothing here is world-readable.
db=/var/lib/keeper/events.db
chgrp keeper "$db"; chmod 0640 "$db"
for f in "$db-wal" "$db-shm"; do
  if [[ -e $f ]]; then chgrp keeper "$f"; chmod g+r,g-w,o-rwx "$f"; fi
done
echo "host upgraded"
if (( ${#missing[@]} )); then
  printf 'WARNING: not everything could be downloaded (%s). Creatures that sign in to their model for themselves are fine; no other model can be tested or given until this is run again with a working connection.\n' "$(IFS=,; echo "${missing[*]}")" >&2
fi
