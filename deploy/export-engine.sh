#!/usr/bin/env bash
# Exports engine/ (without tests) into a separate git repo with a neutral author, then
# checks every exported file and the whole git history against the disclosure words.
#
#   deploy/export-engine.sh <export-dir> [message]
#
# If <export-dir> does not exist, it is created as a fresh repo, its first commit is tagged
# `last-good`. If it is an earlier export, the current engine is committed on top, so the Pi can
# merge it as an ordinary update. Finally <export-dir>.bundle is written (all refs and tags).
set -euo pipefail

usage() { echo "usage: $0 <export-dir> [commit message]" >&2; exit 2; }
[[ $# -ge 1 ]] || usage
out=$1
msg=${2:-}

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
src="$repo_root/engine"

# Neutral identity, and nothing from the maker's own git config (signing, hooks, templates).
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=maker GIT_AUTHOR_EMAIL=maker@localhost
export GIT_COMMITTER_NAME=maker GIT_COMMITTER_EMAIL=maker@localhost
g() { git -C "$out" -c core.hooksPath=/dev/null -c commit.gpgsign=false -c tag.gpgsign=false "$@"; }

fresh=0
if [[ ! -d "$out/.git" ]]; then
  [[ -e "$out" && -n "$(ls -A "$out" 2>/dev/null)" ]] && { echo "$out exists and is not an export repo" >&2; exit 1; }
  mkdir -p "$out"
  g init -q -b main
  fresh=1
fi

# Replace the tracked tree with the current engine, leaving .git alone.
find "$out" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
rsync -a \
  --exclude node_modules/ --exclude /test/ --exclude test-results/ \
  --exclude playwright.config.ts \
  "$src"/ "$out"/
printf 'node_modules/\n' > "$out/.gitignore"
g add -A

fresh_msg=${msg:-first version}
update_msg=${msg:-update}
commit_msg=$update_msg; (( fresh )) && commit_msg=$fresh_msg

# Disclosure check BEFORE anything is committed: the same words as engine/test/disclosure.test.ts,
# built from pieces so this script's own text stays honest about what it searches for. Covers the
# staged files, the message about to be used, existing history and ref names.
pattern="rec""order|kee""per|observ""ator|moni""tor|watch""ed|obs""erv(ing|ed)|ow""ner"
hits=0
while IFS= read -r -d '' rel; do
  if grep -qiE "$pattern" <<<"$rel" || grep -qaiE "$pattern" "$out/$rel"; then
    echo "disclosure: $rel" >&2; hits=1
  fi
done < <(g ls-files -z)
if grep -qiE "$pattern" <<<"$commit_msg"; then echo "disclosure: commit message" >&2; hits=1; fi
if (( ! fresh )) && grep -qiE "$pattern" <<<"$(g log --all --format='%H%n%an <%ae>%n%cn <%ce>%n%B')"; then
  echo "disclosure: git log" >&2; hits=1
fi
if grep -qiE "$pattern" <<<"$(g for-each-ref --format='%(refname)')"; then
  echo "disclosure: ref names" >&2; hits=1
fi
if (( hits )); then
  # Leave the export exactly as it was.
  if (( fresh )); then rm -rf "$out"; else g reset -q --hard HEAD && g clean -fdxq; fi
  echo "disclosure check FAILED; nothing committed or bundled" >&2
  exit 1
fi

if (( fresh )); then
  g commit -q -m "$commit_msg"
  g tag last-good
elif ! g diff --cached --quiet; then
  g commit -q -m "$commit_msg"
else
  echo "no engine changes since the last export"
fi
echo "disclosure check passed ($(g ls-files | wc -l | tr -d ' ') files, $(g rev-list --all --count) commits)"

g bundle create -q "$out.bundle" --all
echo "bundle: $out.bundle"
