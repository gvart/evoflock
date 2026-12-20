#!/usr/bin/env bash
# Last checks before birth. Run as root on the Pi (install.sh puts a copy at
# /usr/local/sbin/birth-check):
#
#   sudo birth-check && sudo systemctl enable --now creature.service
#
# Exits 1 and says why if anything is not ready. Changes nothing.
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
data=/var/lib/creature
fail=0
no() { echo "NOT READY: $*" >&2; fail=1; }

# The reserves that protect the owner's own use are only checked once the scale is known.
scale=$(node -e '
  try { const c = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")); console.log(c.utilizationScale ?? "") }
  catch { console.log("") }' "$data/config.json")
[[ $scale == 1 || $scale == 100 ]] || no "utilizationScale in $data/config.json is '${scale:-unset}', not 1 or 100 (docs/pi-setup.md step 7)"

extra=$(find "$data" -mindepth 1 -maxdepth 1 ! -name config.json -printf '%f ' 2>/dev/null || true)
[[ -z $extra ]] || no "$data must hold only config.json before birth, found: $extra"

for f in /etc/systemd/system/creature.service.d/throwaway.conf \
         /etc/systemd/system/keeper-helper.service.d/throwaway.conf \
         /etc/systemd/system/keeper-recorder.service.d/throwaway.conf \
         /etc/systemd/system/keeper-web.service.d/throwaway.conf \
         /etc/keeper-throwaway.env /var/lib/creature-throwaway /var/lib/keeper-throwaway \
         /home/creature/engine-throwaway /home/creature/home-throwaway; do
  [[ ! -e $f ]] || no "throwaway leftover: $f (docs/pi-setup.md step 6.3)"
done

[[ $(systemctl is-enabled creature.service 2>/dev/null || true) != enabled ]] || no "creature.service is already enabled"

(( fail )) && exit 1
echo "ready for birth"
