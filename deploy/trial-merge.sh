#!/usr/bin/env bash
# Tries an engine update without touching the living repo. Run as root on the Pi:
#
#   sudo bash trial-merge.sh <engine.bundle>
#
# Clones each creature's engine (/home/creature/engine, /var/lib/creatures/<id>/home/engine) into a fresh temporary folder, fetches the bundle there and runs
# the merge update-engine.sh would, without committing. Prints "clean" (exit 0) or the
# conflicting paths (exit 1), then deletes the clone.
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
[[ $# -eq 1 && -f $1 ]] || { echo "usage: $0 <engine.bundle>" >&2; exit 2; }
bundle=$(realpath "$1")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# The clone's upload-pack child only honours safe.directory from protected (global) config.
printf '[safe]\n\tdirectory = *\n' > "$work/gitconfig"
export GIT_CONFIG_GLOBAL="$work/gitconfig"

# creature 1's engine, then each container creature's
engines=(/home/creature/engine)
for d in /var/lib/creatures/*/home/engine; do [[ -d $d/.git ]] && engines+=("$d"); done
status=0
for src in "${engines[@]}"; do
  rm -rf "$work/engine"
  g() { git -C "$work/engine" -c user.name=maker -c user.email=maker@localhost -c safe.directory='*' -c gc.auto=0 -c maintenance.auto=false "$@"; }
  git -c safe.directory='*' clone -q --no-hardlinks "$src" "$work/engine"
  g fetch -q "$bundle" main:refs/maker/main
  if g merge --no-commit --no-ff -q refs/maker/main >/dev/null 2>&1; then continue; fi
  conflicts=$(g diff --name-only --diff-filter=U)
  [[ -n $conflicts ]] || conflicts="(merge failed without conflicting paths)"
  printf '%s:\n%s\n' "$src" "$conflicts"
  status=1
done
(( status )) || echo clean
exit $status
