#!/usr/bin/env bash
# Takes Evoflock off this computer again, with everybody who lives in it: what install.sh, upgrade-host.sh and the observatory
# put on the system. As root; it asks nothing, get.sh --remove does that before:
#
#   sudo bash <stage>/deploy/remove.sh
#
# The programs from the system's own packages stay (Node, Podman, git, ...), because something else may use them by now.
# Can be run again when it broke off.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
cd /
[[ -f /etc/keeper.env || -d /opt/keeper || -d /var/lib/evoflock-export || -d /var/lib/wren-export ]] || { echo "Evoflock is not on this computer." >&2; exit 3; }
say() { printf '\n== %s\n' "$*"; }

say "services"
units=(creature keeper-agent keeper-web keeper-board keeper-recorder keeper-sensors keeper-helper keeper-relay)
for u in "${units[@]}"; do systemctl disable --now "$u" 2>/dev/null || true; done

say "agents"
if command -v podman >/dev/null; then
  # by their exact names: another container is no business of ours
  podman ps -a --format '{{.Names}}' | { grep -E '^creature-[0-9]+$' || true; } | while read -r c; do podman rm -f -t 10 "$c" </dev/null; done
  podman network ls --format '{{.Name}}' | { grep -E '^creature-[0-9]+$' || true; } | while read -r n; do podman network rm "$n" </dev/null; done
  ! podman image exists localhost/creature || podman image rm -f localhost/creature >/dev/null
fi
systemctl disable --now creatures-firewall 2>/dev/null || true

say "files"
rm -f /etc/systemd/system/{creature,keeper-agent,keeper-web,keeper-board,keeper-recorder,keeper-sensors,keeper-helper,keeper-relay,creatures-firewall}.service
rm -rf /etc/systemd/system/creature.service.d
rm -f /etc/systemd/system/systemd-time-wait-sync.service.d/timeout.conf
rmdir /etc/systemd/system/systemd-time-wait-sync.service.d 2>/dev/null || true
systemctl daemon-reload
rm -f /etc/sudoers.d/010-creature /etc/sudoers.d/020-keeper-shot /etc/lightdm/lightdm.conf.d/50-creature-autologin.conf
# the login of before is not known; without one the desktop asks who it is
[[ ! -f /etc/lightdm/lightdm.conf ]] || sed -i 's/^autologin-user=creature$/#autologin-user=/' /etc/lightdm/lightdm.conf
if [[ -f /etc/ssh/sshd_config.d/50-keeper-mirror.conf ]]; then
  rm -f /etc/ssh/sshd_config.d/50-keeper-mirror.conf
  systemctl try-reload-or-restart ssh 2>/dev/null || true
fi
rm -f /usr/local/sbin/{update-engine,birth-check,keeper-mirror-send} /etc/keeper.env /etc/keeper-{recorder,web,agent}.env /etc/creature.env
rm -rf /etc/keeper-mirror /etc/creatures /etc/creature-models /etc/creature-accounts /etc/creature-connections /etc/creature-keys
rm -rf /opt/keeper /opt/keeper-relay /opt/pi /opt/pi.old

say "accounts"
for u in creature keeper-mirror keeper-probe keeper-relay keeper; do
  id "$u" >/dev/null 2>&1 || continue
  pkill -KILL -u "$u" 2>/dev/null || true
  for _ in 1 2 3 4 5; do pgrep -u "$u" >/dev/null || break; sleep 1; done
  userdel "$u"
done
for g in creature keeper keeper-relay keeper-probe; do ! getent group "$g" >/dev/null || groupdel "$g"; done

say "everything they were and knew"
rm -rf /home/creature /var/lib/creature /var/lib/creatures /var/lib/creature-lives /var/lib/keeper /var/lib/keeper-shot-drop /var/lib/keeper-relay
# last: by it one that broke off is known
rm -rf /var/lib/evoflock-export /var/lib/wren-export
say "removed"
