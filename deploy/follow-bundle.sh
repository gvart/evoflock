#!/usr/bin/env bash
# When a house was started from a file, those who came with it have engines of their own history. The next version can be
# merged into those only if it follows it, so the export that is kept here is made anew from the bundle they brought:
#
#   deploy/follow-bundle.sh <export-dir>
#
# Does nothing when nobody moved in since the last time. Says "followed" when it did something.
set -euo pipefail
kept=$1
bundle=/var/lib/keeper/engine/engine.bundle
mark=/var/lib/keeper/moving/follow-engine
[[ -e $mark && -f $bundle ]] || exit 0
new=$(mktemp -d "$(dirname "$kept")/.follow.XXXXXX")
trap 'rm -rf "$new"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
git clone -q -b main "$bundle" "$new/engine"
git -C "$new/engine" remote remove origin
rm -rf "$kept"
mv "$new/engine" "$kept"
rm -f "$mark"
echo followed
