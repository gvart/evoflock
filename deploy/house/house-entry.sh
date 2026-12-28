#!/usr/bin/env bash
# Starts the house in its container: the folders from the one volume, a container runtime of its own, the creatures' image
# and engine, and then the observatory and the relay as compose.yaml has them. Needs --privileged, and the volume at /house.
#
# WEB_PASSWORD_HASH and TZ are those of observatory.env. WEB_APP_KEY_HASH: the key by which the app comes in, hashed the same
# way. BUILD_ARGS: more for the build of the creatures' image, for a network where that needs a proxy.
#
# "== <word>" on a line of its own is read by the desktop app, which shows it as a step: folders, runtime, bodies, engine,
# open. "== ready" comes when the page answers.
# EVOFLOCK_AS=place: no house, but a place for agents of one elsewhere, which comes to them on port 8444 once `observatory-entry
# pair` was run in here.
set -euo pipefail
step() { echo "== $1"; }
SRC=/opt/evoflock
WHY="This is a newer version of the program you run on."

step folders
# the same paths as on a server, all kept in the volume
for d in var/lib/keeper var/lib/creature var/lib/creatures var/lib/creature-lives var/lib/keeper-relay var/lib/docker \
         etc/creatures etc/creature-models etc/creature-accounts etc/creature-connections etc/creature-keys; do
  mkdir -p "/house/$d" "/$d"
  mountpoint -q "/$d" || mount --bind "/house/$d" "/$d"
done
rm -f /var/run/docker.pid /run/docker/containerd/containerd.pid

# before the engine is looked at: a house that moves in brings its own
setpriv --regid=keeper --keep-groups node /opt/keeper/src/main-move-in.ts || echo "a house could not move in" >&2

step runtime
# creatures get a share of the memory and the processors: with cgroups of the second kind only a group without processes
# of its own can give shares to those below it (as the docker:dind image does it)
if [[ -f /sys/fs/cgroup/cgroup.controllers ]]; then
  mkdir -p /sys/fs/cgroup/init
  for _ in 1 2 3 4 5; do
    xargs -rn1 < /sys/fs/cgroup/cgroup.procs > /sys/fs/cgroup/init/cgroup.procs 2>/dev/null || true
    sed -e 's/ / +/g' -e 's/^/+/' < /sys/fs/cgroup/cgroup.controllers > /sys/fs/cgroup/cgroup.subtree_control 2>/dev/null && break
    sleep 0.2
  done
fi
mount --make-rshared / 2>/dev/null || true
# only over its socket, which nobody outside of this container sees
dockerd --host=unix:///var/run/docker.sock --log-level=warn --log-opt max-size=10m --log-opt max-file=3 > /var/log/dockerd.log 2>&1 &
runtime=$!
for i in $(seq 120); do
  docker info >/dev/null 2>&1 && break
  if ! kill -0 "$runtime" 2>/dev/null || (( i == 120 )); then echo "the container runtime does not start:" >&2; tail -20 /var/log/dockerd.log >&2; exit 1; fi
  sleep 0.5
done

observatory='' relay='' stopping=''
stop() {
  stopping=1
  # first those who live here, so that each ends its wake as it would at a shutdown
  local all; all=$(docker ps -q)
  # shellcheck disable=SC2086  # one id a word
  [[ -z $all ]] || docker stop -t 20 $all >/dev/null 2>&1 || true
  kill ${observatory:+"$observatory"} ${relay:+"$relay"} "$runtime" 2>/dev/null || true
  wait "$runtime" 2>/dev/null || true
  exit 0
}
trap stop TERM INT

step bodies
# built here, as nobody may publish it: it has programs in it that are not ours to pass on.
# A new version of its recipe makes a new one; one that is there is kept
recipe=$(cat $SRC/deploy/container/Containerfile $SRC/deploy/container/pi/* | sha256sum | cut -c1-16)
if ! docker image inspect "localhost/creature:$recipe" >/dev/null 2>&1; then
  docker build ${BUILD_ARGS:-} --progress=plain -f $SRC/deploy/container/Containerfile -t "localhost/creature:$recipe" $SRC/deploy/container &
  wait $!
fi
docker tag "localhost/creature:$recipe" localhost/creature

step engine
# kept between versions: only an engine that follows the one a creature was born from can be merged into it
kept=/house/engine-export/engine
mkdir -p "$(dirname "$kept")"
head_of() { git -C "$kept" rev-parse HEAD 2>/dev/null || true; }
[[ $(bash $SRC/deploy/follow-bundle.sh "$kept") != followed ]] || head_of > /house/engine-export/given
before=$(head_of)
bash $SRC/deploy/export-engine.sh "$kept" "$([[ -z $before ]] || echo "$WHY")"
new_engine=''
if [[ -z $before ]]; then install -D -m 0640 -o root -g keeper "$kept.bundle" /var/lib/keeper/engine/engine.bundle
elif [[ $(head_of) != "$(cat /house/engine-export/given 2>/dev/null)" ]]; then new_engine=1; fi
[[ -n $new_engine ]] || head_of > /house/engine-export/given

step open
as=${EVOFLOCK_AS:-house}
if [[ $as == place ]]; then observatory-entry agent & else observatory-entry & fi
observatory=$!
# with a limit of its own to its memory where that can be had, as in compose.yaml
(
  if mkdir -p /sys/fs/cgroup/relay 2>/dev/null && echo 512M > /sys/fs/cgroup/relay/memory.max 2>/dev/null; then echo "$BASHPID" > /sys/fs/cgroup/relay/cgroup.procs || true; fi
  # the observatory's start makes the folders it reads
  until [[ -S /run/keeper/helper.sock ]]; do sleep 0.3; done
  exec observatory-entry relay
) & relay=$!
up() {
  # an agent listens only once a house has it
  if [[ $as == place ]]; then [[ -S /run/keeper/helper.sock ]]; return; fi
  node -e 'fetch(`http://127.0.0.1:${process.env.WEB_PORT}/`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))'
}
until up; do
  kill -0 "$observatory" 2>/dev/null || { echo "the observatory does not start" >&2; exit 1; }
  sleep 0.5
done
step ready
# after an update those who live here get the new engine, one after the other; what one made of its own is kept
(
if [[ -n $new_engine ]]; then
  # whoever just moved in is made ready first
  for _ in $(seq 360); do [[ -e /var/lib/keeper/moving/settling ]] || break; sleep 5; done
  if update-engine "$kept.bundle" "$WHY"; then head_of > /house/engine-export/given; new_engine=''; else echo "not everybody got the new engine; the next start tries again" >&2; fi
fi
# the image of the version before is kept until everybody runs again
[[ -n $new_engine ]] || bash $SRC/deploy/old-images.sh || echo "an earlier image of the agents could not be removed" >&2
) &
# when either ends, the container ends, and is started again
wait -n "$observatory" "$relay" "$runtime" || true
[[ -n $stopping ]] || { echo "a part of the house ended by itself" >&2; exit 1; }
