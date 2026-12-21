#!/usr/bin/env bash
# From the Mac: export the engine, copy everything to the Pi and run install.sh there.
#
#   deploy/push.sh <pi-host>            # first install (or re-run install)
#   deploy/push.sh <pi-host> update "why"  # later: merge a new engine, then update the keeper
#
# The export repo is kept in $EXPORT_DIR (default ~/.cache/creature-export/engine) so later
# exports share history with what is on the Pi.
set -euo pipefail

[[ $# -ge 1 ]] || { echo "usage: $0 <pi-host> [update \"why\"]" >&2; exit 2; }
host=$1
mode=${2:-install}
why=${3:-}
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
export_dir=${EXPORT_DIR:-$HOME/.cache/creature-export/engine}

mkdir -p "$(dirname "$export_dir")"
"$root/deploy/export-engine.sh" "$export_dir" "$why"

stage=/tmp/creature-deploy
# shellcheck disable=SC2029  # $stage is meant to expand locally
ssh "$host" "mkdir -p $stage"
rsync -a --delete "$root/deploy/" "$host:$stage/deploy/"
rsync -a --delete --exclude node_modules/ --exclude test/ --exclude test-results/ "$root/keeper/" "$host:$stage/keeper/"
rsync -a "$export_dir.bundle" "$host:$stage/engine.bundle"

case $mode in
  install) ssh -t "$host" "sudo bash $stage/deploy/install.sh" ;;
  update)
    # One ssh session, so a password-sudo user is asked once; the keeper is only updated after the
    # engine update succeeded.
    ssh -t "$host" "sudo bash $stage/deploy/update-engine.sh $stage/engine.bundle $(printf '%q' "$why") && sudo bash $stage/deploy/update-keeper.sh $stage" ;;
  *) echo "unknown mode: $mode" >&2; exit 2 ;;
esac
