#!/usr/bin/env bash
# Puts Evoflock on this computer, or brings the one that is here up to date. The one file that is needed for it:
#
#   curl -fsSL https://evoflock.com/install.sh | bash
#
# The same command later gets the newest version; whoever lives here stays. More, after `bash -s --`:
#
#   --join http://<address>:8080   this computer joins a house that runs on another one, instead of having its own
#   --screen                       a Raspberry Pi with a desktop: the first agent gets the screen for itself
#   --docker                       in one Docker container, also where it could run without
#   --remove                       takes Evoflock off this computer again, with everybody who lives here, after a question
#   --password                     a new password for its page, when the old one is forgotten; nothing else changes
#   --version v0.3.0               this version and not the newest
#   --from <folder>                a clone of the repository instead of a download
#
# There are two ways, and it takes the one that fits:
#   system   Debian, Ubuntu, Raspberry Pi OS and systems made from them. Evoflock runs on the system itself, without Docker, and
#            Podman, which comes along, keeps the agents apart. from-app.sh does the work, as when the desktop app puts it there.
#   docker   a Mac and every other Linux. The agents need a Linux that this script knows, and Docker brings it: one container
#            and one volume, the same as the desktop app makes on its own computer (desktop/src/here.ts).
#
# It has to run with the bash of a Mac, which is version 3.2.
set -euo pipefail

REPO=gvart/evoflock
SITE=https://evoflock.com
NAME=evoflock LABEL=com.evoflock.house   # as in desktop/src/here.ts

stop() { printf '\n%s\n' "$*" >&2; exit 1; }
get() { # a download that breaks off is tried again, and one that says nothing for a minute is given up and tried again too
  local i r
  for i in 1 2 3; do
    r=0; curl -fsSL --proto '=https' --retry 2 --connect-timeout 20 --speed-limit 100 --speed-time 60 "$@" || r=$?
    # 22: the other side said no. 28: too slow, which curl has tried again by itself. 23: no room to write it
    case $r in 0 | 22 | 23 | 28) return $r ;; esac
    [[ $i == 3 ]] || { echo "The connection broke off. Trying again." >&2; sleep $((i * 5)); }
  done
  return $r
}
root() { if [[ $EUID -eq 0 ]]; then "$@"; else sudo "$@"; fi; }
terminal() { { exec 3</dev/tty; } 2>/dev/null || stop "This asks a question, so run it in a terminal."; }

ask_password() { # sets $password. From the terminal, because the script itself may be what comes in on stdin
  local again
  while :; do
    read -rsp "Choose a password for its page: " password <&3; echo
    (( ${#password} >= 8 )) || { echo "It needs at least 8 characters."; continue; }
    read -rsp "Once more: " again <&3; echo
    [[ $password != "$again" ]] || break
    echo "Those two were different."
  done
}

ask_removal() { # goes on only after a typed yes. $1: what goes
  local said
  terminal
  echo "This takes Evoflock off this computer: $1."
  echo "Everybody who lives here is gone then, with all they know. The only way back is a file saved before under App settings, Environments, Backup."
  read -rp "Type remove to go on: " said <&3
  [[ $said == remove ]] || stop "Nothing was changed."
}

joins_anew() { # whether this computer, which once joined a house, now joins the one at $join: one that was taken out of its house does
  local said was
  [[ -f /etc/keeper-agent.env ]] && systemctl is-enabled --quiet keeper-agent 2>/dev/null || return 1
  was=$(root sed -n 's/^ *"observatory": "\([^"]*\)".*/\1/p' /var/lib/keeper/agent/agent.json 2>/dev/null || true)
  [[ -n $was ]] || return 0
  # the house may have taken it out while it was off, or be gone: this computer was not told then
  { exec 3</dev/tty; } 2>/dev/null || return 1
  echo "This computer belongs to the house at $was."
  read -rp "Type join to let it join the house at $join with a new code. Enter only brings it up to date: " said <&3
  [[ $said == join ]]
}

fetch() { # puts deploy/, engine/ and keeper/ into a new folder, $work
  work=$(mktemp -d /tmp/evoflock-XXXXXXXX)
  trap 'rm -rf "$work"' EXIT
  chmod 755 "$work"   # what runs as other users is read from here
  if [[ -n $from ]]; then
    tar -C "$from" --exclude node_modules --exclude test-results -cf - deploy engine keeper | tar -C "$work" --no-same-owner -xf -
    return
  fi
  if [[ -z $version ]]; then
    # the address of the newest release ends in its name
    version=$(get -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest") || stop "GitHub can't be reached. Is this computer online?"
    version=${version##*/}
    [[ $version == v* ]] || stop "There is no release to be found at GitHub."
  fi
  echo "Getting Evoflock $version"
  get -o "$work/all.tar.gz" "https://github.com/$REPO/archive/refs/tags/$version.tar.gz" || stop "Evoflock $version could not be downloaded."
  tar -C "$work" --no-same-owner --strip-components=1 -xzf "$work/all.tar.gz" || stop "Evoflock $version could not be unpacked. Is there room on the disk of this computer?"
  rm "$work/all.tar.gz"
}

# hashes what comes in on stdin with the page's own code: a command line could be read by everybody on this computer
HASH='const { hashPassword } = await import(process.argv[1])
let pw = ""; for await (const c of process.stdin) pw += c
console.log(hashPassword(pw))'

# the same as the page does under App settings; every browser has to sign in again then. It runs as the one who keeps the page's files
NEW_PASSWORD='const { hashPassword } = await import("/opt/keeper/src/web.ts"), { readSetup, writePasswordHash, writeSetup } = await import("/opt/keeper/src/setup.ts")
let pw = ""; for await (const c of process.stdin) pw += c
const dir = "/var/lib/keeper"; writePasswordHash(dir, hashPassword(pw)); writeSetup(dir, { ...readSetup(dir), passwordChanged: true })'
new_password() { # $@: what runs a command where the house is, as its keeper
  terminal
  ask_password
  printf '%s' "$password" | "$@" node --disable-warning=ExperimentalWarning --input-type=module -e "$NEW_PASSWORD" || stop "That did not work. The lines above say why. Nothing was changed."
  password=''
  echo; echo "The password is changed. Sign in with the new one."
}

# ---- on the system itself

on_system() {
  local mode=observatory hash='' ok=1
  [[ $EUID -eq 0 ]] || { command -v sudo >/dev/null || stop "There is no sudo here. Log in as root and run this again."; echo "It has to install programs, so sudo may ask for your password on this computer."; sudo -v || stop "Without sudo it can't be installed."; }
  # a house in a container that is here already stays one
  DOCKER=(root docker)
  if command -v docker >/dev/null && [[ -n $(house_label $NAME) ]]; then
    [[ -z $join ]] || stop "This computer has a house of its own, in the container $NAME."
    in_docker; return
  fi
  if [[ -n $anew ]]; then
    [[ -f /etc/keeper-web.env ]] || stop "There is no page of Evoflock on this computer. Run this on the one where your home is."
    new_password root runuser -u keeper -- env
    return
  fi
  if [[ -n $remove ]]; then
    [[ -f /etc/keeper.env || -d /opt/keeper || -d /var/lib/evoflock-export || -d /var/lib/wren-export ]] || stop "Evoflock is not on this computer."
    ask_removal "its services, its accounts and its files. Node, Podman and other packages stay"
    fetch
    root bash "$work/deploy/remove.sh" </dev/null || stop "That did not work. The lines above say why. You can run the same command again."
    echo; echo "Evoflock is not on this computer any more."
    return
  fi
  (( $(awk '/^MemTotal/ { print $2 }' /proc/meminfo) >= 900000 )) || stop "This computer has less than 1 GB of memory, which is too little."

  # what is here already? from-app.sh leaves "done" when it came to its end; what broke off is begun again
  if root test -e /var/lib/evoflock-export/done || root test -e /var/lib/wren-export/done; then mode=update
  elif [[ -n $join ]]; then mode=host-agent
  elif [[ -n $screen ]]; then mode=screen; fi
  if [[ $mode != update && ! -d /var/lib/evoflock-export && ! -d /var/lib/wren-export ]] && [[ -f /etc/keeper-web.env || -f /etc/keeper-agent.env ]]; then
    stop "Evoflock was put here with deploy/push.sh, from another computer. Update it from there, in the same way. Nothing was changed."
  fi
  [[ $mode != update || -z $join ]] || ! joins_anew || { mode=host-agent; again=1; }
  # an update needs less when the agents' image stays as it is: from-app.sh looks at that before it changes anything
  [[ $mode == update || -n $again ]] || (( $(df -Pk /var | awk 'NR == 2 { print $4 }') >= 4000000 )) || stop "This computer has less than 4 GB free on its disk, which is too little."
  [[ $mode != screen || -d /etc/lightdm ]] || stop "--screen is for Raspberry Pi OS with its desktop, which this is not. Leave it out: the page opens in any browser."

  case $mode in
    update) echo "Evoflock is here. This brings it up to date, and whoever lives here stays."
      [[ -z $join ]] || echo "It does not join another house by this: a computer keeps the one it has." ;;
    host-agent) terminal; [[ -z $again ]] || echo "Whoever lives here stays."
      echo "This computer joins the house at $join. That takes 5 to 20 minutes. Then you are asked for a code from App settings, Environments there." ;;
    *) terminal; echo "This puts Evoflock on this computer. After one question it needs 5 to 20 minutes and nothing more from you."; ask_password ;;
  esac
  fetch
  if [[ -n $password ]]; then
    root bash "$work/deploy/node.sh"
    hash=$(printf '%s' "$password" | /usr/bin/node --input-type=module -e "$HASH" "$work/keeper/src/web.ts")
    password=''
  fi
  case $mode in
    update) root bash "$work/deploy/from-app.sh" "$work" update </dev/null || ok='' ;;
    host-agent) root bash "$work/deploy/from-app.sh" "$work" host-agent "$join" <&3 || ok='' ;;
    # the second line is the desktop app's key, and there is no app here
    *) printf '%s\n\n' "$hash" | root bash "$work/deploy/from-app.sh" "$work" "$mode" || ok='' ;;
  esac
  [[ -n $ok ]] || stop "That did not work. The lines above say why. You can run the same command again: it goes on from what is there."
  echo
  case $mode in
    update) echo "Evoflock is up to date." ;;
    host-agent) echo "This computer belongs to the house at $join now." ;;
    *) echo "Evoflock is ready. Open http://$(hostname -I | awk '{ print $1 }'):8080 in a browser in your network." ;;
  esac
}

# ---- in one container

d() { "${DOCKER[@]}" "$@"; }

find_docker() { # sets $DOCKER. Docker that runs and can hold a house, or the reason why not
  local mac='' app i said info
  DOCKER=(docker)
  [[ $(uname -s) != Darwin ]] || mac=1
  if [[ -n $mac ]]; then
    [[ $EUID -ne 0 ]] || stop "On a Mac run this without sudo."
    # not every one of them puts its command where a terminal looks
    PATH=$PATH:/usr/local/bin:/opt/homebrew/bin:$HOME/.orbstack/bin:$HOME/.docker/bin:/Applications/Docker.app/Contents/Resources/bin:/Applications/OrbStack.app/Contents/MacOS/xbin
  fi
  if ! command -v docker >/dev/null; then
    [[ -z $mac ]] || stop "The agents live in a small Linux, and on a Mac Docker brings it. Install OrbStack (https://orbstack.dev) or Docker Desktop (https://www.docker.com/products/docker-desktop/), open it once, and run this again."
    stop "On this Linux Evoflock needs Docker. Install it (https://docs.docker.com/engine/install/) and run this again. Without Docker it runs on Debian, Ubuntu and Raspberry Pi OS."
  fi
  if ! said=$(d info 2>&1); then
    if [[ -n $mac ]]; then
      for app in OrbStack Docker; do [[ ! -d /Applications/$app.app ]] || { echo "Starting $app"; open -g -a "$app"; break; }; done
      for (( i = 0; i < 60; i++ )); do ! d info >/dev/null 2>&1 || break; sleep 2; done
    elif [[ $said == *'ermission denied'* ]] && command -v sudo >/dev/null; then DOCKER=(sudo docker); fi
    d info >/dev/null || stop "Docker is here, but it does not answer. Start it and run this again."
  fi
  info=$(d info --format '{{.OSType}} {{.MemTotal}} {{.SecurityOptions}}' 2>/dev/null) || stop "This is not Docker itself but something that stands in for it. The house needs Docker."
  [[ $info != *rootless* ]] || stop "This is a rootless Docker. The house needs one that runs as a service of the system."
  (( $(echo "$info" | awk '{ print $2 }') >= 1800000000 )) || stop "Docker may use less than 2 GB of memory here. Give it 4 GB or more in its settings, under Resources."
}

# "<label>" of the house in a container here, or nothing
house_label() { d container inspect --format "{{index .Config.Labels \"$LABEL\"}}" "$1" 2>/dev/null || true; }
taken() { (exec 4<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
free_port() { local p=$1; while taken "$p"; do p=$((p + 1)); done; echo "$p"; }
here_address() {
  local a=''
  if [[ $(uname -s) == Darwin ]]; then a=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)
  else a=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' || true); fi
  echo "${a:-localhost}"
}

in_docker() {
  local label='' port='' boards='' hash='' zone image volume=evoflock-house last='' step old='' i count free
  [[ -z $join ]] || stop "Only Debian, Ubuntu, Raspberry Pi OS and systems made from them can join a house on another computer. This one can have a house of its own: run this without --join."
  [[ -z $screen ]] || stop "--screen is for Raspberry Pi OS with its desktop."
  label=$(house_label $NAME)
  if [[ -n $anew ]]; then
    [[ -n $label ]] || stop "Evoflock is not on this computer. Run this on the one where your home is."
    [[ $(d container inspect --format '{{.State.Running}}' $NAME) == true ]] || stop "Evoflock is not running. Start it, and run this again."
    new_password d exec -i -u keeper $NAME
    return
  fi
  if [[ -n $label ]]; then
    if [[ -n $remove ]]; then
      ask_removal "the container $NAME and its volume"
      volume=$(d container inspect --format '{{range .Mounts}}{{if eq .Destination "/house"}}{{.Name}}{{end}}{{end}}' $NAME)
      d rm -f $NAME >/dev/null
      [[ -z $volume ]] || d volume rm "$volume" >/dev/null
      d image ls --format '{{.Repository}}:{{.Tag}}' --filter "reference=$NAME-house:*" | while read -r i; do d image rm "$i" >/dev/null 2>&1 </dev/null || true; done
      echo; echo "Evoflock is not on this computer any more."
      return
    fi
    [[ $label == script.* ]] || stop "The Evoflock app looks after the house on this computer and keeps it up to date. Nothing was changed."
    port=$(echo "$label" | cut -d. -f2); boards=$(echo "$label" | cut -d. -f3)
    hash=$(d container inspect --format '{{range .Config.Env}}{{println .}}{{end}}' $NAME | sed -n 's/^WEB_PASSWORD_HASH=//p')
    # its volume is on the disk that Docker has, which on a Mac is not the Mac's own. One that is stopped can't say it
    free=$(d exec $NAME df -Pk /house 2>/dev/null </dev/null | awk 'NR == 2 { print $4 }' || true)
    [[ -z $free ]] || (( free >= 5000000 )) || stop "Docker's disk has only $(awk -v k="$free" 'BEGIN { printf "%.1f", k / 1000000 }') GB free, and an update needs 5 GB. Make some room on it, or give Docker a larger disk in its settings, and run this again. Nothing was changed."
    echo "Evoflock is here. This brings it up to date, and whoever lives here stays."
  else
    [[ -z $remove ]] || stop "Evoflock is not on this computer."
    ! d container inspect $NAME >/dev/null 2>&1 || stop "There is another container named $NAME here. Rename it or remove it, and run this again."
    ! d container inspect wren >/dev/null 2>&1 || [[ -z $(d container inspect --format '{{index .Config.Labels "io.github.gvart.wren.house"}}' wren) ]] || stop "The app looks after the house on this computer. Open it, and it brings the house up to date. Nothing was changed."
    terminal
    echo "This puts Evoflock on this computer, in one Docker container. After one question it needs 5 to 20 minutes and nothing more from you."
    ask_password
  fi
  # one from when the app was called Wren keeps its volume
  ! d volume inspect wren-house >/dev/null 2>&1 || volume=wren-house
  fetch
  image=$NAME-house:script-$(date +%Y%m%d%H%M%S)
  echo "Putting the parts together"
  # without Docker's newer builder, which Colima does not bring, the older one does it
  local newer=--load
  d buildx version >/dev/null 2>&1 || { newer=''; export DOCKER_BUILDKIT=0; }
  d build $newer --target house -f "$work/deploy/container/Observatory.Containerfile" -t "$image" "$work" || stop "The parts could not be fetched or put together. Is this computer online, and is there room on its disk? It needs about 5 GB."
  if [[ -n $password ]]; then
    hash=$(printf '%s' "$password" | d run --rm -i --network none --entrypoint node "$image" --input-type=module -e "$HASH" /opt/keeper/src/web.ts)
    password=''
  fi
  zone=$(readlink /etc/localtime | sed -n 's|.*/zoneinfo/||p' || true)
  if [[ -n $label ]]; then
    # kept until the new one stands
    old=$NAME-before
    d rm -f $old >/dev/null 2>&1 || true
    d stop $NAME >/dev/null; d rename $NAME $old
  else port=$(free_port 8080); boards=$(free_port 8443); fi
  # privileged, because the house has a container runtime of its own with the agents in it
  if ! d run -d --name $NAME --privileged --restart unless-stopped --stop-timeout 60 --tmpfs /run --hostname $NAME \
    --label "$LABEL=script.$port.$boards" --log-opt max-size=10m --log-opt max-file=3 -v "$volume:/house" \
    -p "$port:8080" -p "$boards:$boards" -e "BOARD_FED_PORT=$boards" \
    --add-host host.docker.internal:host-gateway -e AROUND_HOST=host.docker.internal \
    -e "TZ=${zone:-UTC}" -e "WEB_PASSWORD_HASH=$hash" "$image" >/dev/null; then
    d rm -f $NAME >/dev/null 2>&1 || true
    [[ -z $old ]] || { d rename $old $NAME; d start $NAME >/dev/null; }
    stop "The house does not start. The line above says why.${old:+ The one from before runs again.}"
  fi
  for (( i = 0; i < 1200; i++ )); do
    ! curl -fs -m 20 -o /dev/null --noproxy '*' "http://127.0.0.1:$port/" || break
    count=$(d container inspect --format '{{.RestartCount}}' $NAME)
    if (( count >= 3 || i == 1199 )); then
      d logs --tail 30 $NAME >&2
      [[ -z $old ]] || { d rm -f $NAME >/dev/null; d rename $old $NAME; d start $NAME >/dev/null; }
      stop "The house was started, but something in it does not work. Its last lines are above.${old:+ The one from before runs again.}"
    fi
    step=$(d logs $NAME 2>&1 | sed -n 's/^== //p' | tail -1)
    if [[ $step != "$last" ]]; then
      last=$step
      case $step in bodies) echo "Making the rooms of the agents, which takes a few minutes" ;; engine) echo "Making ready what they run on" ;; open) echo "Opening the page" ;; esac
    fi
    sleep 1.5
  done
  if [[ -n $old ]]; then d rm $old >/dev/null; fi
  # images of earlier versions take room and are of no use
  d image ls --format '{{.Repository}}:{{.Tag}}' --filter "reference=$NAME-house:script-*" | while read -r i; do [[ $i == "$image" ]] || d image rm "$i" >/dev/null 2>&1 </dev/null || true; done
  echo
  if [[ -n $label ]]; then echo "Evoflock is up to date."
  else echo "Evoflock is ready. Open http://$(here_address):$port in a browser in your network, or http://localhost:$port here."; fi
  if [[ $(uname -s) == Darwin ]]; then echo "The agents sleep when this Mac sleeps, and Docker has to start with it: both are in the settings, of the Mac and of Docker."; fi
}

# all of it in a function: a download that breaks off half way then runs nothing
main() {
  join='' screen='' version='' from='' password='' work='' docker='' remove='' again='' anew=''
  while (( $# )); do
    case $1 in
      --join) join=${2:-}; [[ $join =~ ^https?://[^/[:space:]]+/?$ ]] || stop "After --join comes the address of the house, such as http://192.168.1.20:8080"; join=${join%/}; shift ;;
      --screen) screen=1 ;;
      --docker) docker=1 ;;
      --remove) remove=1 ;;
      --password) anew=1 ;;
      --version) version=${2:-}; [[ $version =~ ^v[0-9][0-9A-Za-z.-]*$ ]] || stop "After --version comes one such as v0.3.0"; shift ;;
      --from) [[ -d ${2:-}/deploy ]] || stop "After --from comes the folder of a clone."; from=$(cd "$2" && pwd); shift ;;
      *) stop "There is no option $1. Without any, Evoflock is put on this computer." ;;
    esac
    shift
  done
  [[ -z $anew || -z $join$screen$remove ]] || stop "--password goes alone."
  [[ -z $join || -z $screen ]] || stop "Choose one of --join and --screen."
  case $(uname -s) in Linux | Darwin) ;; *) stop "On Windows get the app: $SITE" ;; esac
  case $(uname -m) in x86_64 | aarch64 | arm64) ;; *) stop "This is a 32-bit system. Evoflock needs a 64-bit one, such as Raspberry Pi OS (64-bit)." ;; esac

  if [[ -z $docker && $(uname -s) == Linux ]] && command -v apt-get >/dev/null && [[ -d /run/systemd/system ]]; then on_system
  else find_docker; in_docker; fi
}
main "$@"
