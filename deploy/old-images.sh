#!/usr/bin/env bash
# After an update that worked: takes away the agents' image of earlier versions, which is more than 1 GB each time. As root:
#
#   bash old-images.sh
#
# Only images that Evoflock built itself, that no container was made from, and only once everybody who lives here runs again:
# until then it can be gone back to them. Whoever else uses this runtime keeps all that is theirs.
set -euo pipefail
runtime=podman
command -v podman >/dev/null || runtime=docker
own=localhost/creature
keeper=/var/lib/keeper
now=$("$runtime" image inspect --format '{{.Id}}' "$own" 2>/dev/null) || exit 0
now=${now#sha256:}

# On the system itself an earlier one lost its name to the newer one and has our mark; one with a name that somebody gave it is
# not ours any more. In the house's container each has the name of its recipe.
earlier() { # "<id> <name>" a line
  {
    "$runtime" image ls --no-trunc --filter dangling=true --filter label=creature.sum --format '{{.ID}} -'
    "$runtime" image ls --no-trunc --filter "reference=$own" --format '{{.ID}} {{.Repository}}:{{.Tag}}' | grep -E " $own:[0-9a-f]{16}\$" || true
  } | sed 's/^sha256://' | grep -v "^$now " | sort -u || true
}
unused() {
  local id name
  while read -r id name; do
    [[ -z $id || -n $("$runtime" ps -aq --filter "ancestor=$id") ]] || echo "$id $name"
  done < <(earlier)
}
# whether one is used is looked at last: a container that is about to be made anew still holds the image from before
[[ -n $(earlier) ]] || exit 0

# everybody in a container but those who come for a task and are not called now; each with the moment it was started
all_run() {
  local id said out=''
  for id in $(node -e '
    const fs = require("node:fs"), read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")) } catch { return null } }
    for (const c of read(process.argv[1] + "/creatures.json") ?? []) if (c.enabled && !read(`${process.argv[1]}/creatures/${c.id}/on-task.json`)?.gone) console.log(c.id)' "$keeper"); do
    said=$("$runtime" inspect --format '{{.State.Running}} {{.State.StartedAt}}' "creature-$id" 2>/dev/null) || return 1
    [[ $said == true* ]] || return 1
    out+="$id $said;"
  done
  echo "$out"
}
for (( i = 0; ; i++ )); do
  # still the same after a while: one that ends and is started again does not count as running
  if first=$(all_run) && sleep 20 && [[ $(all_run) == "$first" ]]; then break; fi
  (( i < 12 )) || { echo "not everybody runs again yet, so the earlier image of the agents is kept"; exit 0; }
  sleep 10
done
while read -r id name; do
  [[ -n $id ]] || continue
  [[ $name != - ]] || name=$id
  # without force: one that is used after all stays
  if "$runtime" image rm "$name" >/dev/null; then echo "removed the agents' image of an earlier version"; fi
done < <(unused)
