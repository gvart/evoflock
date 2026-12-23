#!/usr/bin/env bash
# Hands the folders over to this image's own ids, once. An earlier image had the numbers its system gave out, and on
# most hosts those belong to others. Only what has the earlier number changes: a link itself, never what it points at.
# What a creature owns stays its own; of that, only the keeper's group on its data changes, and its home is not looked
# into. The keeper's own folder goes last, so a hand-over that was cut short goes on at the next start.
set -euo pipefail
shopt -s nullglob

# the number a folder has, if it is an earlier one: not root's, not a creature's (60000 and up), not today's (70001 and up)
earlier() {
  local n
  n=$(stat -c "$1" "$2" 2>/dev/null) || return 0
  if (( n > 0 && n < 60000 )); then echo "$n"; fi
}
hand() { chown -h --from="$1" "$2" "${@:3}"; }

uid=$(earlier %u "$KEEPER_DATA")
gid=$(earlier %g "$KEEPER_DATA")
if [[ $gid ]]; then
  for c in "$CREATURES_DIR"/*; do
    hand ":$gid" :keeper "$c"
    [[ -d $c/data ]] || continue
    # it may be awake: a file may go meanwhile, and one made before its folder was changed has the earlier group, so again
    hand ":$gid" :keeper -R "$c/data" || true
    hand ":$gid" :keeper -R "$c/data" || echo "not all of $c/data could be handed over" >&2
  done
  [[ ! -d $LIVES_DIR ]] || hand ":$gid" :keeper -R "$LIVES_DIR"
fi
# creature 1's folder, which nobody lives in here; if somebody does, it is theirs
if [[ ! -e $CREATURE_DATA/brain.db ]]; then
  its_gid=$(earlier %g "$CREATURE_DATA")
  its_uid=$(earlier %u "$CREATURE_DATA")
  [[ ! $its_gid ]] || hand ":$its_gid" :creature -R "$CREATURE_DATA"
  [[ ! $its_uid ]] || hand "$its_uid" creature -R "$CREATURE_DATA"
fi
[[ ! $uid ]] || hand "$uid" keeper -R "$KEEPER_DATA"
[[ ! $gid ]] || hand ":$gid" :keeper -R "$KEEPER_DATA"
[[ ! $uid$gid ]] || echo "the folders were handed over to this image's own ids"
