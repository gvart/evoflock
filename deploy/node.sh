#!/usr/bin/env bash
# Installs the Node that everything here runs on, unless one that is new enough is there. As root. Only /usr/bin/node counts,
# which the services name: a person may have one of their own elsewhere, first in the PATH.
set -euo pipefail
node_major=$(/usr/bin/node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if (( node_major < 26 )); then
  export DEBIAN_FRONTEND=noninteractive
  command -v curl >/dev/null || { apt-get update -q; apt-get install -y -q ca-certificates curl; }
  curl -fsSL https://deb.nodesource.com/setup_26.x | bash -
  apt-get install -y -q nodejs
fi
/usr/bin/node --version
