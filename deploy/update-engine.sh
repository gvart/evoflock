#!/usr/bin/env bash
# Merges a new engine export into the living creature's engine. Run as root on the Pi
# (install.sh puts a copy at /usr/local/sbin/update-engine):
#
#   sudo update-engine <engine.bundle> [why]
#
# Pauses the creature, backs up its brain, then fetches and merges as the creature user. On a
# conflict it aborts the merge, resumes and reports. On success it restarts the creature (still
# paused), leaves it a notice with what changed, and resumes.
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
[[ $# -ge 1 && -f $1 ]] || { echo "usage: $0 <engine.bundle> [why]" >&2; exit 2; }
bundle=$(realpath "$1")
why=${2:-}
engine=/home/creature/engine
data=/var/lib/creature
socket=/run/keeper/helper.sock

helper() { # one JSON command to the helper; fails unless it answers ok
  node --input-type=module -e '
    import { connect } from "node:net"
    const s = connect(process.argv[1]); let buf = ""
    s.setEncoding("utf8"); s.setTimeout(70000, () => { console.error("helper timeout"); process.exit(1) })
    s.on("error", (e) => { console.error(e.message); process.exit(1) })
    s.on("connect", () => s.write(process.argv[2] + "\n"))
    s.on("data", (c) => { buf += c })
    s.on("end", () => { const r = JSON.parse(buf); if (!r.ok) { console.error(r.error); process.exit(1) } })
  ' "$socket" "$1"
}
as_creature() { runuser -u creature -- env HOME=/home/creature "$@"; }
g() { as_creature git -C "$engine" -c user.name=maker -c user.email=maker@localhost "$@"; }

# The "why" goes into the creature's notice: same disclosure words as export-engine.sh.
pattern="rec""order|kee""per|observ""ator|moni""tor|watch""ed|obs""erv(ing|ed)|ow""ner"
if grep -qiE "$pattern" <<<"$why"; then echo "the reason text fails the disclosure check" >&2; exit 1; fi

# Not born yet (creature.service not enabled): only merge. No pause, notice or restart.
born=0
[[ $(systemctl is-enabled creature.service 2>/dev/null || true) == enabled ]] && born=1

resumed=1
resume() { (( resumed )) || { helper '{"do":"resume"}' && resumed=1; }; }
if (( born )); then
  echo "pausing"
  helper '{"do":"pause"}'
  resumed=0
  trap 'resume || echo "could not resume; resume from the observatory" >&2' EXIT
  echo "backing up the brain"
  if [[ -e $data/brain.db ]]; then helper '{"do":"backup"}'; else echo "no brain yet, nothing to back up"; fi
else
  echo "creature.service is not enabled (not born yet): merging only"
fi

# Recorded in the keeper's log before merging. The stage copy is used when /opt/keeper does not
# have note.ts yet (the first push that brings it).
note_ts=/opt/keeper/src/note.ts
[[ -f $note_ts ]] || note_ts=$(dirname "$(realpath "$0")")/../keeper/src/note.ts
if [[ -f $note_ts ]]; then
  runuser -u keeper -- env KEEPER_DATA=/var/lib/keeper node "$note_ts" owner-update "${why:-engine update}"
else
  echo "note.ts not found; no owner-update recorded" >&2
fi

# every new creature is born from the latest engine: kept where the helper finds it
install -D -m 0640 -o root -g keeper "$bundle" /var/lib/keeper/engine/engine.bundle

cp "$bundle" /tmp/engine-update.bundle && chmod 0644 /tmp/engine-update.bundle
before=$(g rev-parse HEAD)
g fetch -q /tmp/engine-update.bundle main:refs/maker/main
rm -f /tmp/engine-update.bundle

if [[ -n $(g status --porcelain) ]]; then
  g add -A
  g -c user.name=creature -c user.email=creature@localhost commit -q -m "uncommitted changes before update"
fi

if ! g merge --no-edit -m "update from maker" refs/maker/main; then
  g merge --abort 2>/dev/null || true
  echo "CONFLICT: the merge was aborted and the engine is unchanged." >&2
  echo "Resolve it by hand in $engine (as creature), or adjust the export, then run again." >&2
  exit 1
fi

if [[ $(g rev-parse HEAD) == "$before" ]]; then
  echo "already up to date"
  exit 0
fi

if ! g diff --quiet "$before" HEAD -- package.json package-lock.json; then
  (cd "$engine" && as_creature npm ci --omit=dev --no-audit --no-fund)
fi

if (( ! born )); then
  echo "merged: $before -> $(g rev-parse --short HEAD)"
  exit 0
fi

# Restart while still paused, so no wake can take the notice and then be killed by the restart.
echo "restarting"
systemctl try-restart creature.service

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
    fs.writeFileSync(f + ".tmp", JSON.stringify({ text: t })); fs.renameSync(f + ".tmp", f)
  })' "$data"

resume
echo "updated: $before -> $(g rev-parse --short HEAD)"
