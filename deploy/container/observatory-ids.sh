#!/usr/bin/env bash
# Hands the folders over to this image's own ids. An earlier image had the numbers its system gave out, and on most
# hosts those belong to others. Only what has such a number changes: a link itself, never what it points at. What a
# creature owns stays its own; of that, only the keeper's group on its data changes, and its home is not looked into.
# Each start looks again, folder by folder: a backup that was put back, or a hand-over cut short, has earlier numbers too.
set -euo pipefail
shopt -s nullglob

# the earlier numbers in a folder: not root's, not a creature's (60000 and up), not today's (70001 and up)
earlier() { # -gid or -uid, the folder, how deep
  local as=%G
  [[ $1 == -gid ]] || as=%U
  find "$2" "${@:3}" "$1" +0 "$1" -60000 -printf "$as\n" 2>/dev/null | sort -un || true
}
handed=
# Until nothing there has one: a creature may be awake, and a file made before its folder was changed has the earlier group.
hand() { # -gid or -uid, the new owner, the folder, -R for all that is in it
  local n nums tries=0 colon=: deep=(-maxdepth 0)
  [[ $1 == -gid ]] || colon=
  [[ -z ${4:-} ]] || deep=()
  while nums=$(earlier "$1" "$3" ${deep[@]+"${deep[@]}"}); [[ $nums ]]; do
    if (( ++tries > 10 )); then echo "not all of $3 could be handed over; the next start tries again" >&2; return 0; fi
    # a file may go meanwhile
    for n in $nums; do chown -h --from="$colon$n" "$colon$2" ${4:+"$4"} "$3" || true; done
    handed=1
  done
}

for c in "$CREATURES_DIR"/*; do
  hand -gid keeper "$c"
  [[ ! -d $c/data ]] || hand -gid keeper "$c/data" -R
done
[[ ! -d $LIVES_DIR ]] || hand -gid keeper "$LIVES_DIR" -R
# creature 1's folder, which nobody lives in here; if somebody does, it is theirs
if [[ -d $CREATURE_DATA && ! -e $CREATURE_DATA/brain.db ]]; then
  hand -gid creature "$CREATURE_DATA" -R
  hand -uid creature "$CREATURE_DATA" -R
fi
if [[ -d $KEEPER_DATA ]]; then
  hand -uid keeper "$KEEPER_DATA" -R
  hand -gid keeper "$KEEPER_DATA" -R
fi
[[ ! $handed ]] || echo "the folders were handed over to this image's own ids"
