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
ask() { curl -sS --fail-with-body -H "cookie: $cookie" -H "origin: $at" -H 'content-type: application/json' "$@"; }

# what is tried below comes from the clone, so the way to the newest release is tried by itself
# shellcheck disable=SC2016
{ sed '$d' deploy/get.sh; echo 'from="" version=""; fetch; ls "$work/deploy" "$work/engine" "$work/keeper" >/dev/null; echo "== it finds $version"'; } | bash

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
  seen() { for _ in $(seq 60); do ! ask "$at/api/hosts" | grep '"status":"online"' || return 0; sleep 2; done; ask "$at/api/hosts"; fails "the house does not see it"; }
  seen; echo "== it joined"
  # taken out of the house in its page, it can come back by the same command
  ask -X DELETE "$at/api/hosts/$(ask "$at/api/hosts" | sed 's/.*"hosts":\[{"id":"\([^"]*\)".*/\1/')"; echo
  for _ in $(seq 30); do sudo test -e /var/lib/keeper/agent/agent.json || break; sleep 1; done
  run --join "$at" | tee /tmp/back.log
  grep -q 'Whoever lives here stays' /tmp/back.log || fails "it did not see that it is here"
  seen; echo "== it joined again"; exit 0
fi

# again: up to date, nothing asked, the same password
run $options | tee /tmp/again.log
grep -q 'whoever lives here stays' /tmp/again.log || fails "it did not see that it is here"
! grep -q 'Choose a password' /tmp/again.log || fails "it asked for a password again"
cookie=$(enter "$password"); [[ -n $cookie ]] || fails "the password was lost"
echo "== it was brought up to date"

# the password was forgotten
old=$password password='another one for tests'
run $options --password
[[ -n $(enter "$password") ]] || fails "the new password does not open the page"
[[ -z $(enter "$old" 2>/dev/null || true) ]] || fails "the old password still opens the page"
if ask "$at/api/creatures"; then fails "who was signed in with the old password still is"; fi
cookie=$(enter "$password"); echo "== it has a new password"

# somebody is born, so that there is more to take away than an empty house
ask -d '{"step":"done","data":{}}' "$at/api/setup"; echo
model=$(ask -d '{"name":"Nobody","provider":"local","baseUrl":"http://localhost:9999","modelId":"none","contextWindow":65536}' "$at/api/models" | sed 's/.*"id":"\([^"]*\)".*/\1/')
ask -d '{"runtime":"container","lifespanDays":null,"mode":"with","firstMessage":"Hello.","model":"'"$model"'","limit":{"kind":"time","minutesPerDay":60}}' "$at/api/creatures"; echo
if [[ $way == system ]]; then
  for i in $(seq 30); do ! sudo podman ps -a --format '{{.Names}}' | grep creature- || break; (( i < 30 )) || fails "nobody was born"; sleep 2; done
fi

if [[ $way == system ]]; then
  # one that push.sh put there has no export of its own. The app may open it, and take it over when the person says so
  stage=$(mktemp -d); chmod 755 "$stage"; cp -R deploy engine keeper "$stage/"; echo >> "$stage/engine/README.md"
  sudo rm -rf /var/lib/evoflock-export
  before=$(sudo cat /etc/keeper-web.env)
  take() { printf '%s\n%s\n' "$(printf 'x')" "$1" | sudo bash "$stage/deploy/from-app.sh" "$stage" observatory "${@:2}"; }
  if take '' > /tmp/there.log 2>&1; then fails "it was changed without a yes"; fi
  grep -qx 'THERE: 8080 yes' /tmp/there.log || { cat /tmp/there.log; fails "it does not say what is there"; }
  [[ $(sudo cat /etc/keeper-web.env) == "$before" && ! -e /var/lib/evoflock-export ]] || fails "it changed something without a yes"
  # shellcheck disable=SC2016
  take 'scrypt$00$00' take || fails "it could not be taken over"
  cookie=$(enter "$password"); [[ -n $cookie ]] || fails "the password was lost"
  sudo grep -qxF 'WEB_APP_KEY_HASH=scrypt$00$00' /etc/keeper-web.env || fails "the app has no key"
  sudo git -C /var/lib/evoflock-export/engine log --oneline | awk 'END { exit NR < 2 }' || fails "the history does not go on"
  sudo sh -c 'ls /var/lib/creatures/*/home/engine/README.md' || fails "whoever lives there did not get the new version"
  ask "$at/api/creatures" | grep '"id"' >/dev/null || fails "whoever lived there is gone"
  take '' || fails "it is not brought up to date after that"
  echo "== it was taken over"
fi

# what of Evoflock is on the system: nothing, once it was taken away
left() { sudo sh -c "ls -d /etc/keeper* /etc/creature* /opt/keeper* /opt/pi /opt/pi.* /var/lib/creature* /var/lib/keeper* /var/lib/evoflock* /home/creature /etc/sudoers.d/*creature* /etc/systemd/system/keeper* /etc/systemd/system/creature* 2>/dev/null; getent passwd | grep -E '^(creature|keeper)'; getent group | grep -E '^(creature|keeper)'; podman ps -aq; podman network ls --format '{{.Name}}' | grep creature; nft list tables | grep creatures; true"; }

if [[ $way == system ]]; then
  # erased from the page: the house takes itself off its computer, with whoever lives there, and nothing else goes
  sudo sh -c 'echo "not of Evoflock" > /etc/not-evoflock; mkdir -p /var/lib/not-evoflock; echo kept > /var/lib/not-evoflock/file'
  # the house was started anew just before, and keeps who is signed in only while it runs
  cookie=$(enter "$password"); [[ -n $cookie ]] || fails "the password was lost"
  packages=$(dpkg -l | wc -l); units=$(systemctl list-unit-files --state=enabled --no-legend | grep -Ev 'keeper|creature' | sort)
  ask "$at/api/environments" | grep -q '"erases":true' || fails "the house does not say that it can erase itself"
  name=$(ask "$at/api/environments" | sed 's/.*"called":"\([^"]*\)".*/\1/')
  if ask -d '{"name":"not its name"}' "$at/api/house/erase"; then fails "it was erased without its name"; fi
  # nor by the route for plain commands, with the name or without
  if ask -d '{"do":"erase"}' "$at/api/command"; then fails "it took an erase as a plain command"; fi
  if ask -d "{\"do\":\"erase\",\"name\":\"$name\"}" "$at/api/command"; then fails "it took an erase as a plain command"; fi
  sleep 5
  enter "$password" | grep . >/dev/null || fails "a wrong name changed something"
  ask -d "{\"name\":\"$name\"}" "$at/api/house/erase"; echo
  for i in $(seq 90); do [[ -n $(left) ]] || break; sleep 2; done
  [[ -z $(left) ]] || { left; sudo journalctl --no-pager -n 60 -u 'evoflock-erase-*' || true; fails "something of it is left after erasing from the page"; }
  ! curl -fs -o /dev/null "$at/" || fails "the page is still there"
  [[ $(sudo cat /etc/not-evoflock) == 'not of Evoflock' && $(sudo cat /var/lib/not-evoflock/file) == kept ]] || fails "it took away what was not its own"
  [[ $(dpkg -l | wc -l) == "$packages" ]] || fails "packages changed by erasing"
  [[ $(systemctl list-unit-files --state=enabled --no-legend | grep -Ev 'keeper|creature' | sort) == "$units" ]] || fails "other services changed by erasing"
  echo "== it erased itself from the page, and nothing else"
  # and the computer takes a new house afterwards
  run $options
  cookie=$(enter "$password"); [[ -n $cookie ]] || fails "a new house does not open after erasing"
  # what the erased house had is not in it: the model that was added there for the one who was born
  models=$(ask --retry 10 --retry-connrefused --retry-delay 2 "$at/api/models") || fails "the new house does not answer"
  [[ $models != *'"Nobody"'* ]] || fails "something of the erased house is still there"
  echo "== a new house was put there afterwards"
fi

# removed: not without a yes, and then nothing is left of it
if ANSWER=no run $options --remove; then fails "it was removed without a yes"; fi
enter "$password" | grep . >/dev/null || fails "a no changed something"
ANSWER=remove run $options --remove
! curl -fs -o /dev/null "$at/" || fails "the page is still there"
if [[ $way == docker ]]; then
  [[ -z $(docker ps -aq --filter name=evoflock)$(docker volume ls -q --filter name=evoflock)$(docker image ls -q 'evoflock-house') ]] || { docker ps -a; docker volume ls; docker image ls; fails "something of it is left"; }
else
  left=$(left)
  [[ -z $left ]] || { echo "$left"; fails "something of it is left"; }
fi
echo "== it was removed"
