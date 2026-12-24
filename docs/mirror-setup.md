# Mirror setup

The mirror keeps a second, independently verified copy of the Pi's event log on another machine.
That machine pulls from the Pi over ssh; the Pi never connects out. **The Pi holds no key for the
mirror machine.** Which machine runs the mirror (a Mac, a Linux box, a VPS) is the owner's choice.
Nothing here is activated by the install scripts: follow these steps by hand when you want a mirror.

The mirror checks every row against the hash chain it already holds and trusts nothing the Pi says
about itself. Faults are `gap` (a row is missing), `broken` (a row does not hash), and `rewritten`
(the Pi no longer holds the mirror's newest event unchanged, or its history is shorter). The next
pull reports the verdict back to the Pi, where the observatory can show it.

`broken` and `rewritten` are sticky: the mirror keeps reporting them on every pull, even if the Pi
later looks fine again, and a later `gap` does not replace them (a newer `broken` or `rewritten`
does), until you have looked into it and run
`node receive.ts --db <path> --clear`. `gap` clears itself once the missing rows arrive and verify.

Anything else that goes wrong is a `fault`: ssh fails or exits non-zero, the output passes 64 MB,
there is no end line, a line is not JSON, a field has the wrong type, or the database refuses a row.
A fault stores nothing from that batch, keeps the last verdict for the next pull, records
`last_error` and `last_error_at` in the mirror's `meta` table, raises an alert and exits 3.

**A memory that is deleted for good** goes from the mirror too, with the next pull. The Pi sends fingerprints of its words and
what each event hashes to without them. The mirror takes the words out of its own copy, and also looks for them in events that
the Pi has trimmed by then. So the Pi can have words taken out here, but never put any in; anything else is `broken`. Each time,
`alerts.log` gets a `note: a memory was deleted for good, …` line: if you did not delete one, look into it. While a `broken` or
`rewritten` verdict stands, nothing is taken out, and `--clear` drops what was asked for until then.

An older mirror does not know this: it keeps the words, and after a deletion it can report a `fault`. When you update the Pi,
copy `chain.ts` and `receive.ts` again (step 4).

## 1. Make a key on the mirror machine

```sh
ssh-keygen -t ed25519 -N '' -f ~/.ssh/aware_mirror
```

## 2. Allow it on the Pi

The Pi upgrade must already have run: it creates the `keeper-mirror` account,
`/etc/keeper-mirror/authorized_keys` and `/usr/local/sbin/keeper-mirror-send`.

Append the public key with `restrict` and the forced command in front, so the key gets no shell,
no forwarding and no pty, and can only run the sender:

```sh
# on the Pi, with the contents of ~/.ssh/aware_mirror.pub from the mirror machine
echo 'restrict,command="/usr/local/sbin/keeper-mirror-send" ssh-ed25519 AAAA... mirror' | sudo tee -a /etc/keeper-mirror/authorized_keys
```

## 3. Connect once by hand and check the host key

The receiver runs with `BatchMode=yes`, so it cannot accept a new host key. Connect once yourself:

```sh
ssh -i ~/.ssh/aware_mirror -o IdentitiesOnly=yes keeper-mirror@pi.local 'pull 0'
```

Before you answer `yes`, compare the fingerprint ssh shows with the Pi's own, read on the Pi:

```sh
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

Accept only if they match. The command prints events and an end line.

## 4. Copy the receiver and run it once

`mirror/` has no dependencies; it needs Node 24 or newer.

```sh
# only the runtime files; the tests need the keeper sources and stay in the repo
ssh me@mirror-machine 'mkdir -p ~/aware-mirror/data'
scp mirror/package.json mirror/chain.ts mirror/receive.ts me@mirror-machine:~/aware-mirror/
# on the mirror machine
node ~/aware-mirror/receive.ts --host keeper-mirror@pi.local --key ~/.ssh/aware_mirror --db ~/aware-mirror/data/events.db
```

It prints `ok head <n> added <n>` and exits 0, or exits 3 on a fault. Set `MIRROR_ALERT_CMD` to a
program that takes the message as its one argument to be told some other way.

## 5. Schedule it every 15 minutes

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

## 6. Read the alerts

Every problem appends one line to `alerts.log` next to the database
(`~/aware-mirror/data/alerts.log`): `<ISO time> <status> at seq <n>` for a chain fault, or
`<ISO time> fault <message>` when a pull could not finish. While a `broken` or `rewritten` verdict
stands, every run adds `<ISO time> <status> still stands; clear it with --clear` and runs the alert
command again. Alert lines carry no text from the Pi, have no control characters and are at most 300
characters long. If `MIRROR_ALERT_CMD` fails, an `alert-cmd-failed` line is added. If the mirror cannot
write its own state or `alerts.log`, it prints to stderr and exits 3. A quiet `alerts.log` does not prove
the mirror is working. A pull that never runs (the timer is off, or the machine is asleep or
gone) writes nothing, so also check that `run.log` or `journalctl --user -u aware-mirror` shows
recent `ok` lines.
