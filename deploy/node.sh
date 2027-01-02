#!/usr/bin/env bash
# Installs the Node that everything here runs on, unless one that is new enough is there. As root. Only /usr/bin/node counts,
# which the services name: a person may have one of their own elsewhere, first in the PATH.
set -euo pipefail
node_major=$(/usr/bin/node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if (( node_major < 26 )); then
  export DEBIAN_FRONTEND=noninteractive
  free=$(dirname "${BASH_SOURCE[0]}")/apt-free.sh
  bash "$free"
  command -v curl >/dev/null || { apt-get update -q || true; apt-get install -y -q ca-certificates curl; }
  # what https://deb.nodesource.com/setup_26.x does, but only its own source is asked: that script stops when any other one on
  # this computer is dead
  at=https://deb.nodesource.com key=/usr/share/keyrings/nodesource.asc list=/etc/apt/sources.list.d/nodesource.sources
  arch=$(dpkg --print-architecture)
  [[ $arch == amd64 || $arch == arm64 ]] || { echo "There is no Node 26 for this kind of processor ($arch)." >&2; exit 1; }
  install -d -m 0755 /usr/share/keyrings
  curl -fsSL --retry 3 --connect-timeout 20 --max-time 60 "$at/gpgkey/nodesource-repo.gpg.key" -o "$key.new" || { rm -f "$key.new"; echo "Node could not be fetched from deb.nodesource.com. Is this computer online?" >&2; exit 1; }
  chmod 644 "$key.new"; mv "$key.new" "$key"
  rm -f /etc/apt/sources.list.d/nodesource.list
  printf 'Types: deb\nURIs: %s/node_26.x\nSuites: nodistro\nComponents: main\nArchitectures: %s\nSigned-By: %s\n' "$at" "$arch" "$key" > "$list"
  printf 'Package: nodejs\nPin: origin deb.nodesource.com\nPin-Priority: 600\n' > /etc/apt/preferences.d/nodejs
  chmod 644 "$list" /etc/apt/preferences.d/nodejs
  bash "$free"
  apt-get update -q -o Dir::Etc::sourcelist="$list" -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=0
  bash "$free"
  apt-get install -y -q nodejs
fi
/usr/bin/node --version
