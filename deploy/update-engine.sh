#!/usr/bin/env bash
# Merges a new engine export into the living creature's engine. Run as root on the Pi
# (install.sh puts a copy at /usr/local/sbin/update-engine):
#
#   sudo update-engine <engine.bundle> [why]
#
# In container mode it runs in the observatory's container, which has it too (see README.md).
#
# Pauses the creature, backs up its brain, then fetches and merges as the creature user. On a
# conflict it aborts the merge, resumes and reports. On success it restarts the creature (still
# paused), leaves it a notice with what changed, and resumes.
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
[[ $# -ge 1 && -f $1 ]] || { echo "usage: $0 <engine.bundle> [why]" >&2; exit 2; }
bundle=$(realpath "$1")
why=${2:-}
socket=/run/keeper/helper.sock
registry=/var/lib/keeper/creatures.json
# CREATURE=<id> updates one creature in a container; without it, creature 1 and then every other one.
creature=${CREATURE:-1}
runtime=podman
command -v podman >/dev/null || runtime=docker
if [[ $creature == 1 ]]; then
  engine=/home/creature/engine
  data=/var/lib/creature
  keeper_data=/var/lib/keeper
  target=''
  as_creature() { runuser -u creature -- env HOME=/home/creature "$@"; }
else
  [[ $creature =~ ^[0-9]+$ ]] || { echo "CREATURE must be a creature id" >&2; exit 2; }
  uid=$(node -e 'const c = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).find((c) => c.id === Number(process.argv[2])); if (!c) process.exit(1); console.log(c.uid)' "$registry" "$creature") \
    || { echo "no creature $creature" >&2; exit 1; }
  engine=/var/lib/creatures/$creature/home/engine
  data=/var/lib/creatures/$creature/data
  keeper_data=/var/lib/keeper/creatures/$creature
  target=",\"creature\":$creature"
  as_creature() { setpriv --reuid="$uid" --regid="$uid" --clear-groups -- env HOME=/nonexistent PATH=/usr/local/bin:/usr/bin:/bin "$@"; }
fi

helper() { # one JSON command to the helper; fails unless it answers ok
  node --input-type=module -e '
    import { connect } from "node:net"
    const s = connect(process.argv[1]); let buf = ""
    s.setEncoding("utf8"); s.setTimeout(process.argv[2].includes("backup") ? 0 : 70000, () => { console.error("helper timeout"); process.exit(1) })
    s.on("error", (e) => { console.error(e.message); process.exit(1) })
    s.on("connect", () => s.write(process.argv[2] + "\n"))
    s.on("data", (c) => { buf += c })
    s.on("end", () => { const r = JSON.parse(buf); if (!r.ok) { console.error(r.error); process.exit(1) } })
  ' "$socket" "$1"
}
without_internet() { # by what the helper keeps; when that cannot be read, nobody knows, so it counts as without
  [[ -e /etc/creature-models/bounds.json ]] || return 1
  local says=0
  node -e 'const b = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))[process.argv[2]]; process.exit(b && b.off.includes("internet") ? 0 : 3)' /etc/creature-models/bounds.json "$creature" 2>/dev/null || says=$?
  (( says != 3 ))
}
# what its folder says is to be run along with git is not run here
g() { as_creature git -C "$engine" -c core.hooksPath=/dev/null -c core.fsmonitor=false -c user.name=maker -c user.email=maker@localhost "$@"; }

# The "why" goes into the creature's notice: same disclosure words as export-engine.sh.
pattern="rec""order|kee""per|observ""ator|moni""tor|watch""ed|obs""erv(ing|ed)|ow""ner"
if grep -qiE "$pattern" <<<"$why"; then echo "the reason text fails the disclosure check" >&2; exit 1; fi

# Recorded in the keeper's log before anything changes (pause, backup, merge, restart), so all of it is expected. The stage copy is used when /opt/keeper does not
# have note.ts yet (the first push that brings it).
note_ts=/opt/keeper/src/note.ts
[[ -f $note_ts ]] || note_ts=$(dirname "$(realpath "$0")")/../keeper/src/note.ts
if [[ -f $note_ts ]]; then
  runuser -u keeper -- env KEEPER_DATA="$keeper_data" node "$note_ts" owner-update "${why:-engine update}"
else
  echo "note.ts not found; no owner-update recorded" >&2
fi

# then every creature in a container, each on its own; one that fails does not stop the others
others() {
  [[ $creature == 1 && -f $registry ]] || return 0
  local id failed=0
  for id in $(node -e 'for (const c of JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))) console.log(c.id)' "$registry"); do
    # an ended life's engine went to its archive: nothing lives there to update until a new life
    [[ -d /var/lib/creatures/$id/home/engine ]] || { echo "creature $id has no living engine: skipped"; continue; }
    CREATURE=$id bash "$(realpath "$0")" "$bundle" "$why" || { echo "creature $id was not updated" >&2; failed=1; }
  done
  return $failed
}

# no creature 1 in container mode: the engine for the next births, and then the others
if [[ $creature == 1 && ${BARE_HOST:-} == off ]]; then
  install -D -m 0640 -o root -g keeper "$bundle" /var/lib/keeper/engine/engine.bundle
  others
  exit
fi

# Not born yet (creature.service not enabled): only merge. No pause, notice or restart.
born=0
if [[ $creature == 1 ]]; then
  [[ $(systemctl is-enabled creature.service 2>/dev/null || true) == enabled ]] && born=1
else
  node -e 'process.exit(JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).find((c) => c.id === Number(process.argv[2]))?.enabled ? 0 : 1)' "$registry" "$creature" && born=1
fi
echo "== creature $creature"

# whoever was on pause before stays so
paused=0
[[ ! -e $data/control/pause ]] || paused=1
resumed=1
resume() { (( resumed )) || { helper "{\"do\":\"resume\"$target}" && resumed=1; }; }
if (( born )); then
  echo "pausing"
  if (( ! paused )); then helper "{\"do\":\"pause\"$target}"; resumed=0; fi
  trap 'resume || echo "could not resume; resume from the observatory" >&2' EXIT
  echo "backing up the brain"
  if [[ -e $data/brain.db ]]; then helper "{\"do\":\"backup\"$target}"; else echo "no brain yet, nothing to back up"; fi
else
  echo "creature.service is not enabled (not born yet): merging only"
fi

# every new creature is born from the latest engine: kept where the helper finds it
install -D -m 0640 -o root -g keeper "$bundle" /var/lib/keeper/engine/engine.bundle

cp "$bundle" /tmp/engine-update.bundle && chmod 0644 /tmp/engine-update.bundle
before=$(g rev-parse HEAD)
g fetch -q /tmp/engine-update.bundle main:refs/maker/main || {
  rm -f /tmp/engine-update.bundle
  echo "This engine does not follow the one this creature was born from: export it into the same folder as before (see README.md, Install)." >&2
  exit 1
}
rm -f /tmp/engine-update.bundle

if [[ -n $(g status --porcelain) ]]; then
  g add -A
  g -c user.name=creature -c user.email=creature@localhost commit -q -m "uncommitted changes before update"
fi

# what to go back to when the packages can't be had: its own changes are in it
own=$(g rev-parse HEAD)
# npm throws its packages away before it fetches the new ones. They stand here until those are there, out of git's sight; when they
# still do, the last update was cut off in the middle, and the packages are fetched again even when the code is the newest
aside=$engine/.git/packages-before
cut=''
[[ ! -d $aside ]] || cut=yes

if ! g merge --no-edit -m "update from maker" refs/maker/main; then
  g merge --abort 2>/dev/null || true
  echo "CONFLICT: the merge was aborted and the engine is unchanged." >&2
  echo "Resolve it by hand in $engine (as creature), or adjust the export, then run again." >&2
  exit 1
fi

if [[ -z $cut && $(g rev-parse HEAD) == "$before" ]]; then
  echo "already up to date"
  resume; trap - EXIT
  others
  exit
fi

put_aside() { [[ -n $cut || ! -d $engine/node_modules ]] || as_creature mv "$engine/node_modules" "$aside"; }
no_packages() {
  as_creature rm -rf "$engine/node_modules"
  # after one that was cut off the code may be the newer one already: then they are only lent, and it is tried again the next time
  if [[ -n $cut ]]; then as_creature cp -a "$aside" "$engine/node_modules"
  elif [[ -d $aside ]]; then as_creature mv "$aside" "$engine/node_modules"; fi
  g reset -q --hard "$own"
  echo "The packages for the new version could not be fetched, so creature $creature is as it was. Is this computer online? Try again." >&2
  exit 1
}
if [[ -n $cut ]] || ! g diff --quiet "$before" HEAD -- package.json package-lock.json; then
  # Without the internet it cannot fetch them itself. They are fetched in a container on another network, where nothing of
  # its own may run: only when they are the maker's list, and without their scripts.
  if without_internet; then
    if ! g diff --quiet refs/maker/main HEAD -- package.json package-lock.json .npmrc; then
      g reset -q --hard "$own"
      echo "Creature $creature has no internet and has its own list of packages, so the new ones cannot be fetched for it. Let it use the internet, update, and switch it off again." >&2
      exit 1
    fi
    put_aside
    "$runtime" network inspect creature-0 >/dev/null 2>&1 || "$runtime" network create --subnet 10.90.0.0/24 --gateway 10.90.0.1 creature-0 >/dev/null
    owner=$(stat -c '%u:%g' "$engine")
    "$runtime" run --rm --user "$owner" --pids-limit 512 --cap-drop=ALL --security-opt no-new-privileges --network creature-0 -e HOME=/tmp -e NPM_CONFIG_PREFIX=/tmp/npm -w /engine -v "$engine:/engine" localhost/creature \
      npm ci --omit=dev --ignore-scripts --no-audit --no-fund || no_packages
  else
    put_aside
    if [[ $creature == 1 ]]; then (cd "$engine" && as_creature npm ci --omit=dev --no-audit --no-fund) || no_packages
    # with the node its container has, in a container of its own
    else "$runtime" run --rm --user "$uid:$uid" --pids-limit 512 --cap-drop=ALL --security-opt no-new-privileges --network "creature-$creature" -e HOME=/home/creature -v "/var/lib/creatures/$creature/home:/home/creature" localhost/creature \
      sh -c 'cd /home/creature/engine && npm ci --omit=dev --no-audit --no-fund' || no_packages
    fi
  fi
  # out of the way in one step: half of them must not look like an update that was cut off
  [[ ! -d $aside ]] || { as_creature mv "$aside" "$aside-old"; as_creature rm -rf "$aside-old"; }
fi

if (( ! born )); then
  echo "merged: $before -> $(g rev-parse --short HEAD)"
  others
  exit
fi

# Restart while still paused, so no wake can take the notice and then be killed by the restart.
echo "restarting"
if [[ $creature == 1 ]]; then systemctl try-restart creature.service
else
  # Restarted by this, or made anew by the helper: it does that as soon as it sees one that is not running, and that may come
  # first. Either way it then has the new engine. Not a second time: whoever starts too often gets its last good engine back.
  runs() { "$runtime" inspect --format '{{.State.Running}} {{.State.StartedAt}}' "creature-$creature" 2>/dev/null || true; }
  was=$(runs)
  if [[ $was == true* ]]; then
    # a container goes on with the image it was made from: one from an earlier image is only stopped, and the helper makes it anew
    act=restart
    [[ $("$runtime" inspect --format '{{.Image}}' "creature-$creature" 2>/dev/null) == "$("$runtime" image inspect --format '{{.Id}}' localhost/creature 2>/dev/null)" ]] || act=stop
    said=$("$runtime" "$act" -t 30 "creature-$creature" 2>&1) || true
    for (( i = 0; ; i++ )); do
      now=$(runs)
      [[ $now != true* || $now == "$was" ]] || break
      (( i < 60 )) || { echo "$said" >&2; echo "the container of creature $creature does not start again" >&2; exit 1; }
      sleep 1
    done
  fi
fi

# A commit whose subject is the why would repeat the same text, so it is left out.
changes=$(g log --format='%s' "$before..refs/maker/main" | grep -vxF -- "$why" | head -20 | sed 's/^/- /' || true)
text="Your code was updated by the person who made you.${why:+ Why: $why}"
[[ -z $changes ]] || text+="
What changed:
$changes"
printf '%s' "$text" | as_creature node -e '
  const fs = require("node:fs"), path = require("node:path")
  let t = ""; process.stdin.on("data", (c) => (t += c)).on("end", () => {
    const f = path.join(process.argv[1], "control", "notice.json")
    fs.mkdirSync(path.dirname(f), { recursive: true })
    // one that it has not read yet is not lost
    let before = ""
    try { before = JSON.parse(fs.readFileSync(f, "utf8")).text ?? "" } catch {}
    if (before) t = before + "\n\n" + t
    fs.writeFileSync(f + ".tmp", JSON.stringify({ text: t })); fs.renameSync(f + ".tmp", f)
  })' "$data"

resume; trap - EXIT
echo "updated: $before -> $(g rev-parse --short HEAD)"
others
