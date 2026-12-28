#!/usr/bin/env bash
# From the Mac: export the engine, copy everything to the Pi and run install.sh there.
#
#   deploy/push.sh <pi-host>            # first install (or re-run install), all-in-one
#   deploy/push.sh <host> install --observatory                      # headless observatory
#   deploy/push.sh <host> install --host-agent --observatory <url>   # asks for the pairing code there
#   deploy/push.sh <pi-host> update "why"  # later: upgrade the host, merge a new engine, update the keeper
#   deploy/push.sh <pi-host> keeper        # later: upgrade the host and update the keeper only
#
# The export repo is kept in $EXPORT_DIR (default ~/.cache/creature-export/engine) so later
# exports share history with what is on the Pi.
set -euo pipefail

[[ $# -ge 1 ]] || { echo "usage: $0 <host> [install [--all-in-one | --observatory | --host-agent --observatory <url>] | update \"why\" | keeper]" >&2; exit 2; }
host=$1
mode=${2:-install}
why=''
install_args=()
if [[ $mode == install ]]; then install_args=("${@:3}"); else why=${3:-}; fi
# the plan is checked here, before anything is copied; a pairing code is never passed on a command line
if [[ $mode == install ]]; then
  for a in ${install_args[@]+"${install_args[@]}"}; do [[ $a != --pair ]] || { echo "use --host-agent; install.sh asks for the code on the host" >&2; exit 2; }; done
  bash "$(dirname "${BASH_SOURCE[0]}")/install.sh" --dry-run ${install_args[@]+"${install_args[@]}"}
fi
args=''
(( ${#install_args[@]} == 0 )) || args=$(printf ' %q' "${install_args[@]}")
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
export_dir=${EXPORT_DIR:-$HOME/.cache/creature-export/engine}

if [[ $mode != keeper ]]; then
  mkdir -p "$(dirname "$export_dir")"
  "$root/deploy/export-engine.sh" "$export_dir" "$why"
fi

stage=/tmp/creature-deploy
# shellcheck disable=SC2029  # $stage is meant to expand locally
ssh "$host" "mkdir -p $stage"
rsync -a --delete "$root/deploy/" "$host:$stage/deploy/"
rsync -a --delete --exclude node_modules/ --exclude test/ --exclude test-results/ "$root/keeper/" "$host:$stage/keeper/"
[[ $mode == keeper ]] || rsync -a "$export_dir.bundle" "$host:$stage/engine.bundle"

if [[ $mode == update ]]; then
  # The creature's own commits must merge cleanly. trial-merge.sh prints "clean" or the
  # conflicting paths; on a conflict we stop before anything on the Pi has changed.
  if ! ssh -t "$host" "sudo bash $stage/deploy/trial-merge.sh $stage/engine.bundle"; then
    echo "trial merge failed (conflicting paths above); nothing changed on the Pi" >&2
    exit 1
  fi
fi

case $mode in
  install) ssh -t "$host" "sudo bash $stage/deploy/install.sh$args" ;;
  update)
    # One ssh session, so a password-sudo user is asked once; the keeper is only updated after the
    # host upgrade and the engine update succeeded.
    ssh -t "$host" "sudo bash $stage/deploy/enough-room.sh $stage && sudo bash $stage/deploy/upgrade-host.sh $stage && sudo bash $stage/deploy/update-engine.sh $stage/engine.bundle $(printf '%q' "$why") && sudo bash $stage/deploy/update-keeper.sh $stage && sudo bash $stage/deploy/old-images.sh" ;;
  # No engine bundle and no notice: the creature's engine repo is untouched.
  keeper) ssh -t "$host" "sudo bash $stage/deploy/enough-room.sh $stage && sudo bash $stage/deploy/upgrade-host.sh $stage && sudo bash $stage/deploy/update-keeper.sh $stage && sudo bash $stage/deploy/old-images.sh" ;;
  *) echo "unknown mode: $mode" >&2; exit 2 ;;
esac
