# Mirror setup

The mirror keeps a second, independently verified copy of the Pi's event log on another machine.
That machine pulls from the Pi over ssh; the Pi never connects out. **The Pi holds no key for the
mirror machine.** Which machine runs the mirror (a Mac, a Linux box, a VPS) is the owner's choice.
Nothing here is activated by the install scripts: follow these steps by hand when you want a mirror.

The mirror checks every row against the hash chain it already holds and trusts nothing the Pi says
about itself. Faults are `gap` (a row is missing), `broken` (a row does not hash), and `rewritten`
(the Pi no longer holds the mirror's newest event unchanged, or its history is shorter). The next
pull reports the verdict back to the Pi, where the observatory can show it.

## 1. Make a key on the mirror machine

```sh
ssh-keygen -t ed25519 -N '' -f ~/.ssh/aware_mirror
```

## 2. Allow it on the Pi

Append the public key to `/etc/keeper-mirror/authorized_keys` with `restrict` in front, so it gets no
shell, no forwarding and no pty; sshd forces the `keeper-mirror-send` command for that account anyway.

```sh
# on the Pi, with the contents of ~/.ssh/aware_mirror.pub from the mirror machine
echo 'restrict ssh-ed25519 AAAA... mirror' | sudo tee -a /etc/keeper-mirror/authorized_keys
```

## 3. Copy the receiver and run it once

`mirror/` has no dependencies; it needs Node 24 or newer.

```sh
scp -r mirror/ me@mirror-machine:~/aware-mirror
# on the mirror machine
mkdir -p ~/aware-mirror/data
node ~/aware-mirror/receive.ts --host keeper-mirror@pi.local --key ~/.ssh/aware_mirror --db ~/aware-mirror/data/events.db
```

It prints `ok head <n> added <n>` and exits 0, or exits 3 on a fault. Set `MIRROR_ALERT_CMD` to a
program that takes the message as its one argument to be told some other way.

## 4. Schedule it every 15 minutes

### Mac: launchd

Save as `~/Library/LaunchAgents/local.aware.mirror.plist` (replace `me` with your user name), then
run `launchctl load ~/Library/LaunchAgents/local.aware.mirror.plist`.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>local.aware.mirror</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/node</string>
    <string>/Users/me/aware-mirror/receive.ts</string>
    <string>--host</string><string>keeper-mirror@pi.local</string>
    <string>--key</string><string>/Users/me/.ssh/aware_mirror</string>
    <string>--db</string><string>/Users/me/aware-mirror/data/events.db</string>
  </array>
  <key>StartInterval</key><integer>900</integer>
  <key>StandardOutPath</key><string>/Users/me/aware-mirror/data/run.log</string>
  <key>StandardErrorPath</key><string>/Users/me/aware-mirror/data/run.log</string>
</dict>
</plist>
```

### Linux: systemd user timer

`~/.config/systemd/user/aware-mirror.service`:

```ini
[Unit]
Description=Pull and verify the aware event log

[Service]
Type=oneshot
ExecStart=/usr/bin/node %h/aware-mirror/receive.ts --host keeper-mirror@pi.local --key %h/.ssh/aware_mirror --db %h/aware-mirror/data/events.db
```

`~/.config/systemd/user/aware-mirror.timer`:

```ini
[Unit]
Description=Pull the aware event log every 15 minutes

[Timer]
OnBootSec=5min
OnUnitActiveSec=15min
Persistent=true

[Install]
WantedBy=timers.target
```

Then `systemctl --user daemon-reload && systemctl --user enable --now aware-mirror.timer`, and
`loginctl enable-linger $USER` so it runs while you are logged out.

## 5. Read the alerts

Every fault appends one line, `<ISO time> <status> at seq <n>`, to `alerts.log` next to the
database (`~/aware-mirror/data/alerts.log`). An empty or missing file means every pull verified.
