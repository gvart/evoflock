#!/usr/bin/env bash
# Puts Evoflock on a computer or brings it up to date: what the desktop app runs on another one, over SSH, and get.sh on its
# own. As root, from a folder with deploy/, engine/ and keeper/:
#
#   sudo bash <stage>/deploy/from-app.sh <stage> observatory              # on stdin: the password's hash, the app key's hash
#        ... observatory local                                           # the same; at first only this computer can open the page
#        ... observatory take                                            # the same, also over one that push.sh put there
#   sudo bash <stage>/deploy/from-app.sh <stage> host-agent <observatory> # writes "== code", then on stdin: the pairing code
#   sudo bash <stage>/deploy/from-app.sh <stage> screen                   # an observatory whose first creature has the screen
#   sudo bash <stage>/deploy/from-app.sh <stage> update                   # whatever of these is there, as it is
#
# No app key (an empty line): one that is there stays.
#
# The engine's export is kept here, not on the computer with the app: each later engine must follow the one the creatures
# were born from. A machine that was set up with push.sh has that history in its newest bundle. So it can be taken over, when
# the person says so: from then on push.sh, whose export is on somebody's own computer, no longer fits it.
set -euo pipefail
stage=$(realpath "$1") mode=$2 observatory=${3:-}
[[ $EUID -eq 0 ]] || { echo "run as root (sudo)" >&2; exit 1; }
cd /   # a home that only its owner may read stops git and npm, which run as other users
export PATH=/usr/sbin:/usr/bin:/sbin:/bin:$PATH   # the Node of node.sh before any other
secret='' key='' kind=--observatory
if [[ $mode == screen ]]; then mode=observatory kind=--all-in-one; fi
if [[ $mode == observatory ]]; then IFS= read -r secret; IFS= read -r key; fi
# nothing below may take what is said to somebody else, or wait for a person
exec 9<&0 < /dev/null
refuse() { echo "REFUSED: $*" >&2; exit 3; }
kept=/var/lib/evoflock-export/engine
# the app was called Wren when it was put here first
[[ ! -d /var/lib/wren-export || -e /var/lib/evoflock-export ]] || mv /var/lib/wren-export /var/lib/evoflock-export
why="This is a newer version of the program you run on."

here=''
if [[ -f /etc/keeper-agent.env ]] && systemctl is-enabled --quiet keeper-agent 2>/dev/null; then here=host-agent
elif [[ -f /etc/keeper-web.env ]]; then here=observatory; fi
# one that broke off half way is begun again from the start: install.sh leaves alone what is there
[[ ! -d $kept || -e /var/lib/evoflock-export/done ]] || here=
if [[ $mode == update ]]; then [[ -n $here ]] || refuse "Evoflock is not there yet."; fi
[[ -z $here || $mode == update || $here == "$mode" ]] || refuse "$([[ $here == observatory ]] && echo "Evoflock already runs there, with a house of its own." || echo "That computer already belongs to another house.")"
taken=''
if [[ -n $here && ! -d $kept ]]; then
  newest=/var/lib/keeper/engine/engine.bundle
  if [[ $observatory == take && -f $newest ]]; then
    install -d -m 0700 "$(dirname "$kept")"
    new=$(mktemp -d "$(dirname "$kept")/.take.XXXXXX")
    GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 git clone -q -b main "$newest" "$new/engine" || { rm -rf "$new"; refuse "The history of the version there could not be read. Nothing was changed."; }
    git -C "$new/engine" remote remove origin
    mv "$new/engine" "$kept"
    rmdir "$new"
    taken=yes
    # it is whole, not one that broke off
    touch /var/lib/evoflock-export/done
  else
    # for the app, which then offers to open it or to take it over: the port of its page, and whether that can be done
    port=$(sed -n 's/^WEB_PORT=\([0-9]*\)$/\1/p' /etc/keeper-web.env 2>/dev/null || true)
    [[ $here != observatory ]] || echo "THERE: ${port:-8080} $([[ -f $newest ]] && echo yes || echo no)"
    refuse "Evoflock was put there in another way. Open it by its address instead, and update it as it was installed."
  fi
fi

# not into somebody else's place. One of ours that broke off half way may hold them already
if [[ -z $here && ! -f /etc/keeper.env ]] && command -v ss >/dev/null; then
  # a computer that joins has no page and no boards of its own
  if [[ $mode == host-agent ]]; then ports=(8090 8091 8444); else ports=(8080 8090 8091 8443); fi
  for p in "${ports[@]}"; do
    [[ -z $(ss -Hltn "sport = :$p") ]] || refuse "Another program on that computer uses the port $p, which Evoflock needs. Stop it, or use Evoflock with Docker."
  done
fi

room=$(bash "$stage/deploy/enough-room.sh" "$stage") || { [[ -z $taken ]] || rm -rf /var/lib/evoflock-export; refuse "$room"; }

say() { printf '\n== %s\n' "$*"; }
say "tools"
export DEBIAN_FRONTEND=noninteractive
# one that begins in between is waited for by apt itself
apt_conf=$(mktemp); trap 'rm -f "$apt_conf"' EXIT
echo 'DPkg::Lock::Timeout "600";' > "$apt_conf"; chmod 644 "$apt_conf"; export APT_CONFIG=$apt_conf
bash "$stage/deploy/apt-free.sh"
dpkg --configure -a   # what broke off half way the last time
# one dead source that somebody added years ago is no reason to stop: what is needed and missing stops the line after it
apt-get update -q || echo "Not every source of programs on this computer answered as it should. It goes on with the others." >&2
bash "$stage/deploy/apt-free.sh"
apt-get install -y -q ca-certificates curl git rsync
say "engine export"
install -d -m 0700 "$(dirname "$kept")"
bash "$stage/deploy/follow-bundle.sh" "$kept"
bash "$stage/deploy/export-engine.sh" "$kept" "$([[ -z $here ]] || echo "$why")"
install -m 0644 "$kept.bundle" "$stage/engine.bundle"

if [[ -n $here ]]; then
  # one that could not be taken over stays with whoever kept it so far
  bash "$stage/deploy/trial-merge.sh" "$stage/engine.bundle" || { [[ -z $taken ]] || rm -rf /var/lib/evoflock-export; refuse "A creature there changed its engine in a way that does not fit the new version. Nothing was changed."; }
  bash "$stage/deploy/upgrade-host.sh" "$stage"
  bash "$stage/deploy/update-engine.sh" "$stage/engine.bundle" "$why"
  bash "$stage/deploy/update-keeper.sh" "$stage"
  say "old images"
  bash "$stage/deploy/old-images.sh" || echo "an earlier image of the agents could not be removed" >&2
elif [[ $mode == observatory ]]; then
  [[ $observatory != local ]] || export APP_WEB_HOST=127.0.0.1
  APP_PASSWORD_HASH=$secret bash "$stage/deploy/install.sh" "$kind"
fi
if [[ $mode == observatory && -n $key ]]; then
  # whoever is root there may come in: the app that did this keeps the key
  f=/etc/keeper-web.env
  { grep -v '^WEB_APP_KEY_HASH=' "$f" || true; printf 'WEB_APP_KEY_HASH=%s\n' "$key"; } > "$f.new"
  chown root:keeper "$f.new"; chmod 0640 "$f.new"; mv "$f.new" "$f"
  systemctl restart keeper-web
elif [[ $mode == host-agent ]]; then
  # no desktop: what a person has on that computer stays as it is. Again also when it was here: it may belong to a new house
  CODE_FD=9 bash "$stage/deploy/install.sh" --host-agent --observatory "$observatory" --headless
fi
if [[ $observatory == local ]] && grep -qx 'WEB_HOST=0.0.0.0' /etc/keeper-web.env; then echo "== open to others"; fi
touch /var/lib/evoflock-export/done
say "from-app done"
