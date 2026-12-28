#!/usr/bin/env bash
# Whether the disk has room for an installation or an update, looked at before anything is changed. Says what is missing and
# ends with 3 when it has not:
#
#   bash enough-room.sh <stage>
set -euo pipefail
stage=$1
# where the agents' image is kept, which is by far the largest part
at=$(podman info --format '{{.Store.GraphRoot}}' 2>/dev/null || true)
at=${at:-/var/lib/containers}
until [[ -d $at ]]; do at=$(dirname "$at"); done
# a new image stands beside the one from before until the agents run on it
gb=4
sum=$(cat "$stage/deploy/container/Containerfile" "$stage/deploy/container/pi/"* | sha256sum | cut -c1-16)
[[ $(podman image inspect --format '{{index .Labels "creature.sum"}}' localhost/creature 2>/dev/null || true) != "$sum" ]] || gb=1
free=$(df -Pk "$at" | awk 'NR == 2 { print $4 }')
(( free < gb * 1000000 )) || exit 0
echo "The disk has only $(awk -v k="$free" 'BEGIN { printf "%.1f", k / 1000000 }') GB free, and this needs $gb GB. Make some room on it and try again. Nothing was changed."
exit 3
