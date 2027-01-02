#!/usr/bin/env bash
# Waits while another program installs something on this computer: a Debian or Ubuntu brings itself up to date by itself, often
# just after its start, and apt gives up at once as long as that goes on. Called before each use of apt. It always ends well:
# after twenty minutes apt is tried all the same, and says itself who is in its way.
set -euo pipefail
read -ra locks <<< "${APT_LOCKS:-/var/lib/dpkg/lock-frontend /var/lib/dpkg/lock /var/lib/apt/lists/lock /var/cache/apt/archives/lock}"
most=${APT_WAIT:-1200} told=''
inodes=" $(stat -c %i "${locks[@]}" 2>/dev/null | tr '\n' ' ')" || true
holder() { # the program that holds one of them, as its number. A lock that is only waited for has "->" in its line
  local kind how pid file
  while read -r _ kind _ how pid file _; do
    if [[ $kind == POSIX && $how == WRITE && $inodes == *" ${file##*:} "* ]]; then echo "$pid"; return; fi
  done <<< "$(cat /proc/locks)"   # at once: read bit by bit, a line can be missed while others come and go
}
busy() { # free is only what was seen free three times
  for _ in 1 2 3; do pid=$(holder); [[ -z $pid ]] || return 0; sleep 0.1; done
  return 1
}
while busy && (( SECONDS < most )); do
  [[ -n $told ]] || echo "Another program installs something on this computer: $(cat "/proc/$pid/comm" 2>/dev/null || echo "number $pid"). This goes on when it is done."
  told=yes
  sleep "${APT_PAUSE:-3}"
done
exit 0
