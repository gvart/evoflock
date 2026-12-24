#!/usr/bin/env bash
# Puts Evoflock on this very computer with deploy/get.sh and uses it. ONLY on a machine for tests: GitHub's, see
# .github/workflows/install.yml. From the root of the repository:  .github/install/try.sh system | docker | join
set -euo pipefail
way=$1 password='a password for tests' at=http://127.0.0.1:8080
fails() { echo "FAILED: $*" >&2; exit 1; }
run() { OPTIONS="--from . $*" expect .github/install/get.exp "$password"; }
enter() { # the cookie of somebody who knows the password
  curl -fsS --retry 10 --retry-connrefused --retry-delay 2 -o /dev/null -D - -H 'content-type: application/json' -d "{\"password\":\"$1\"}" "$at/login" | tr -d '\r' | sed -n 's/^[Ss]et-[Cc]ookie: \([^;]*\).*/\1/p'
}
ask() { curl -fsS -H "cookie: $cookie" -H "origin: $at" -H 'content-type: application/json' "$@"; }

if [[ $way == system ]]; then options=''; else options=--docker; fi
run $options
cookie=$(enter "$password"); [[ -n $cookie ]] || fails "the password does not open the page"
ask "$at/api/creatures" >/dev/null
[[ -z $(enter wrong 2>/dev/null || true) ]] || fails "any password opens the page"
echo "== it opens"

if [[ $way == join ]]; then
  # the house in the container is the other computer; this one joins it
  docker rename evoflock other
  at=http://$(hostname -I | awk '{ print $1 }'):8080; cookie=$(enter "$password")
  export at cookie
  # shellcheck disable=SC2016,SC2089,SC2090  # get.exp gives it to a shell
  export CODE='curl -fsS -X POST -H "cookie: $cookie" -H "origin: $at" -H "content-type: application/json" -d "{}" "$at/api/hosts/pair" | sed "s/.*\"code\":\"\([^\"]*\)\".*/\1/"'
  run --join "$at"
  for _ in $(seq 60); do ! ask "$at/api/hosts" | grep '"status":"online"' || { echo "== it joined"; exit 0; }; sleep 2; done
  ask "$at/api/hosts"; fails "the house does not see it"
fi

# again: up to date, nothing asked, the same password
run $options | tee /tmp/again.log
grep -q 'whoever lives here stays' /tmp/again.log || fails "it did not see that it is here"
! grep -q 'Choose a password' /tmp/again.log || fails "it asked for a password again"
cookie=$(enter "$password"); [[ -n $cookie ]] || fails "the password was lost"
echo "== it was brought up to date"
