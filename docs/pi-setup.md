# Setting up a Raspberry Pi by hand

The [desktop app](../desktop/README.md) does this for you. This is the long way, for whoever wants to see and check each step.

These are the owner's steps, in order. Everything runs from the Mac except where it says "on the Pi".

## 1. Flash the OS

1. In Raspberry Pi Imager choose **Raspberry Pi OS (64-bit)**, the Desktop version (it uses the labwc Wayland desktop).
2. In the Imager's settings: set a hostname (for example `creature-pi`), create **your own** admin user (not `creature`; install.sh makes that one), turn on SSH with your public key, and set Wi-Fi if you need it.
3. Boot the Pi with a screen attached.

## 2. SSH

From the Mac: `ssh <you>@creature-pi.local`. If that works, you're done here. Every later step uses `<pi-host>` for that address.

## 3. Network separation

Put the Pi on its own network (a guest network or VLAN) so that it **can't** reach your other home devices, while your devices **can** still open connections to it (port 22 for SSH and 8080 for the observatory). If your router can't do one-way access, join the Pi's network from the Mac when you need it. Never leave your own logins, cards or keys on the Pi.

## 4. Install

From the repo on the Mac:

```
deploy/push.sh <pi-host>
```

This is the all-in-one install. For the other ways see [Install it yourself](self-hosting.md).

This exports the engine (without tests, neutral author `maker`, tag `last-good`), checks the export for disclosure words, copies `deploy/`, `keeper/` and `engine.bundle` to `/tmp/creature-deploy` on the Pi, and runs `install.sh` there with sudo. It asks for:

- an observatory password, twice (not shown). Only its scrypt hash is stored, in `/etc/keeper-web.env`.

Running it again is safe. It never touches an existing `brain.db` or `events.db`, and never replaces the engine once it is there.

What it sets up:

| What | Where |
|---|---|
| Engine (git repo, owned by `creature`) | `/home/creature/engine` |
| Creature's working folder | `/home/creature/home` |
| Brain, journal, control | `/var/lib/creature` (owner `creature`) |
| Events, screenshots, backups | `/var/lib/keeper` (owner `keeper`, mode 0750) |
| Copies of its canvas (`~/canvas`), with a still picture of each | `/var/lib/keeper/canvas`; for creature N `/var/lib/keeper/creatures/N/canvas` |
| Screenshot drop folder | `/var/lib/keeper-shot-drop` (`keeper:creature`, mode 2770) |
| Keeper code | `/opt/keeper` (`root:keeper`, mode 0750) |
| Services | `creature`, `keeper-recorder`, `keeper-helper`, `keeper-web` |
| Engine updater | `/usr/local/sbin/update-engine` |
| Desktop autologin as `creature` | `/etc/lightdm/lightdm.conf.d/50-creature-autologin.conf` |
| Pi, the program for most models | `/opt/pi` |
| Those models and their keys | `/etc/creature-models` (`root:keeper-relay`, mode 0750) |
| Accounts for creatures, set up once, encrypted | `/etc/creature-accounts` (`root:root`, mode 0700) |
| Connections, encrypted | `/etc/creature-connections` (`root:keeper-relay`, mode 0750) |
| The keys to those two | `/etc/creature-keys` (`root:keeper-relay`, mode 0750; the one for accounts is readable by root only) |
| What the paid ones cost | `/var/lib/keeper-relay/spend.db` (owner `keeper-relay`, mode 0600) |
| Kiosk (Chromium on the face, http://127.0.0.1:7070) | `/home/creature/.config/autostart/creature-face.desktop` |

The kiosk uses the XDG autostart folder, which Raspberry Pi OS's labwc session runs through `lxsession-xdg-autostart` from `/etc/xdg/labwc/autostart`. A `~/.config/labwc/autostart` file is not used, because it would replace the system one (panel and desktop). Daily brain backups run inside `keeper-helper`, so there is no backup timer.

`creature.service` stays **disabled** until birth. Re-running install.sh after birth leaves it enabled. Before birth the only file in `/var/lib/creature` is `config.json`, written once as `creature` with `{"homeDir":"/home/creature/home"}` and never overwritten.

## 5. Throwaway checks (never the real creature)

`/var/lib/creature` must stay empty until birth, apart from the `config.json` that install.sh writes: no `brain.db`, no journal, no `control/`. Everything that runs before birth uses a throwaway data folder, a throwaway engine clone and throwaway keeper data. The reboot test needs `creature.service` enabled for a while, so enable it **only** with the throwaway drop-ins below in place, and remove all of it in 5.3.

### 5.1 Set up the throwaway

On the Pi:

```
# throwaway data and working folder for the engine
sudo install -d -m 0750 -o creature -g creature /var/lib/creature-throwaway /home/creature/home-throwaway
echo '{"homeDir":"/home/creature/home-throwaway"}' | sudo -u creature tee /var/lib/creature-throwaway/config.json >/dev/null

# throwaway engine clone, for the rollback test (it keeps the last-good tag)
sudo -u creature git clone -q /home/creature/engine /home/creature/engine-throwaway
(cd /home/creature/engine-throwaway && sudo -u creature env HOME=/home/creature npm ci --omit=dev --no-audit --no-fund)
sudo -u creature git -C /home/creature/engine-throwaway tag -l last-good   # must print last-good

# throwaway keeper data, used by the keeper services while the throwaway runs
sudo install -d -m 0750 -o keeper -g keeper /var/lib/keeper-throwaway /var/lib/keeper-throwaway/screenshots /var/lib/keeper-throwaway/backups
printf 'CREATURE_DATA=/var/lib/creature-throwaway\nKEEPER_DATA=/var/lib/keeper-throwaway\nENGINE_DIR=/home/creature/engine-throwaway\n' \
  | sudo install -m 0640 -o root -g keeper /dev/stdin /etc/keeper-throwaway.env

# creature.service drop-in: fake model, throwaway data, throwaway engine, throwaway guard
sudo install -d -m 0755 /etc/systemd/system/creature.service.d
sudo tee /etc/systemd/system/creature.service.d/throwaway.conf >/dev/null <<'END'
[Service]
Environment=CREATURE_FAKE=1
Environment=CREATURE_DATA=/var/lib/creature-throwaway
WorkingDirectory=/home/creature/home-throwaway
ExecStartPre=
ExecStartPre=+/usr/bin/env CREATURE_DATA=/var/lib/creature-throwaway ENGINE_DIR=/home/creature/engine-throwaway KEEPER_DATA=/var/lib/keeper-throwaway /usr/bin/node /opt/keeper/src/main-guard.ts
ExecStart=
ExecStart=/usr/bin/node /home/creature/engine-throwaway/src/main.ts
END

# keeper drop-ins: a later EnvironmentFile= overrides /etc/keeper.env
for u in keeper-helper keeper-recorder keeper-web; do
  sudo install -d -m 0755 /etc/systemd/system/$u.service.d
  printf '[Service]\nEnvironmentFile=/etc/keeper-throwaway.env\n' | sudo tee /etc/systemd/system/$u.service.d/throwaway.conf >/dev/null
done

sudo systemctl daemon-reload
sudo systemctl restart keeper-helper keeper-recorder keeper-web
systemctl cat creature.service | grep -c throwaway   # must be more than 0
sudo systemctl enable --now creature.service
```

Check that it really runs on the throwaway: after a minute `ls /var/lib/creature-throwaway` shows `brain.db`, and `ls -A /var/lib/creature` shows only `config.json`. If `/var/lib/creature` holds anything else, stop the service and find out why before going on.

### 5.2 What to check

- The kiosk shows the face, and screenshots appear in `/var/lib/keeper-throwaway/screenshots` while it is awake (if not, check `WAYLAND_DISPLAY` in `/etc/keeper-recorder.env` against `ls /run/user/$(id -u creature)`).
- **Reboot recovery:** `sudo reboot`. Afterwards `systemctl is-active creature keeper-helper keeper-recorder keeper-web` shows four `active`, and the face comes back.
- **Rollback**, on the clone only:

  ```
  echo 'this is not javascript' | sudo -u creature tee -a /home/creature/engine-throwaway/src/main.ts >/dev/null
  sudo systemctl restart creature.service
  # wait a minute or two: failed starts are counted, then the guard resets the clone to last-good
  journalctl -u creature.service -b | grep 'guard:'                           # shows "guard: rollback (...)"
  sudo -u creature git -C /home/creature/engine-throwaway status --porcelain  # empty
  systemctl is-active creature.service                                        # active
  ```

- **Restore:** in the observatory, make a backup, wait for a wake, then restore that backup. The engine should come back running. (If `creature.service` is not enabled, a restore swaps the brain but leaves the engine stopped and says so.)

### 5.3 Remove all of it

```
sudo systemctl disable --now creature.service
sudo rm -f /etc/systemd/system/creature.service.d/throwaway.conf
sudo rmdir /etc/systemd/system/creature.service.d 2>/dev/null || true
for u in keeper-helper keeper-recorder keeper-web; do
  sudo rm -f /etc/systemd/system/$u.service.d/throwaway.conf
  sudo rmdir /etc/systemd/system/$u.service.d 2>/dev/null || true
done
sudo rm -f /etc/keeper-throwaway.env
sudo systemctl daemon-reload
sudo systemctl restart keeper-helper keeper-recorder keeper-web
sudo rm -rf /var/lib/creature-throwaway /var/lib/keeper-throwaway /home/creature/engine-throwaway /home/creature/home-throwaway
```

Then confirm: `systemctl is-enabled creature.service` says `disabled`, `systemctl cat creature.service | grep -c throwaway` prints `0`, and `ls -A /var/lib/creature` shows only `config.json`. `birth-check` (step 7) checks all of this again.

## 6. Probe and utilizationScale (only for Claude)

This matters for a creature with a Claude login. One with another model has a limit of its own, in time or money, and needs none of this. The observatory wakes a creature without it too; only `birth-check` (step 7) refuses.

While `utilizationScale` is not set, the engine tells the scale from the readings themselves: a number above 1 is a percent, anything up to 1 a part of the whole (which is what the plan reports today). So the 70% five-hour and 85% weekly reserves, and the limits of projects, count without it, also in a home in a container, which never had this setting. Set it by hand when you want to be sure: if the plan ever reported percents, a use of 1% or less would be read as far too much until it rises above 1.

1. Use Claude Code on your personal plan for a while first (a few real prompts), so the five-hour and weekly utilization are above 0. With every reading at 0 the scale can't be told.
2. On the Pi, run the probe (`node probe/claude-probe.ts`) with a Claude login of yours in its environment, and fill in `docs/probe-results.md`. Readings like `0.23` mean scale `1`; readings like `23` mean scale `100`.
3. Write it into the real config (replace `100` with what the probe showed):

   ```
   sudo -u creature node -e 'const fs=require("node:fs"),f="/var/lib/creature/config.json";const c=JSON.parse(fs.readFileSync(f,"utf8"));c.utilizationScale=Number(process.argv[1]);fs.writeFileSync(f,JSON.stringify(c)+"\n")' 100
   cat /var/lib/creature/config.json
   ```

If every reading stays 0 after real use, stop and find out why before birth.

## 7. Birth

From the observatory, or by hand for a creature with a Claude login:

```
sudo birth-check && sudo systemctl enable --now creature.service
```

`birth-check` (installed from `deploy/birth-check.sh`) refuses while `utilizationScale` in `/var/lib/creature/config.json` is not 1 or 100, while any throwaway drop-in, env file or folder is left, while `/var/lib/creature` holds anything but `config.json`, or when `creature.service` is already enabled.

The observatory is at `http://<pi-host>:8080`.

## When a life ends

Its brain, files and journal are archived read-only. One thing is not: the session history that the program it thought with kept
for itself (`~/.claude` or `~/.pi`). It stays out of the archive and is deleted when the next creature is woken in the same place.

## Later: engine updates

```
deploy/push.sh <pi-host> update "why this change"
```

Before birth (creature.service not enabled) it only merges: no pause, notice or restart. After birth it pauses the creature, backs up its brain, commits any uncommitted edits the creature made to its engine (author `creature`, so nothing is lost), merges the new export as the `creature` user, and on a conflict aborts, resumes and tells you. On success the creature is restarted while still paused (`try-restart`), gets a notice of what changed and why, and is resumed. Keep the export folder (`~/.cache/creature-export/engine`, or `$EXPORT_DIR`): updates build on its history.

When the engine update succeeds, `push.sh` then runs `deploy/update-keeper.sh` on the Pi: the same copy to `/opt/keeper` as `install.sh`, then a restart of `keeper-recorder`, `keeper-web` and `keeper-helper`. It touches nothing in `/var/lib/creature`. If the engine update fails, the keeper is left as it was. A commit whose subject equals the "why" is left out of the creature's "What changed" list, and the heading is dropped when nothing else is left, so it never reads the same text twice.

Before an update that changes the brain's schema, rehearse the migration on a copy of a real brain (the original is never opened for writing):

```
deploy/migrate-copy.sh <brain.db>
```

It prints `user_version` and the row count of each table before and after, the integrity check, and whether `backups/pre-migration-2.db` was made. It exits 1 on any mismatch or failed check.

## Later: keeper-only updates

```
deploy/push.sh <pi-host> keeper
```

Skips the engine export and the bundle. It copies `deploy/` and `keeper/`, then in one ssh session runs `deploy/upgrade-host.sh` and `deploy/update-keeper.sh`. The creature gets no notice and its engine repo is untouched. `update` mode runs `upgrade-host.sh` first as well.

`upgrade-host.sh` is idempotent (files are only rewritten when their content changes). It installs the unit files, writes `creature.service.d/session.conf` with the creature's real `XDG_RUNTIME_DIR`, enables `systemd-time-wait-sync` (with a 300 s start timeout), adds `CREATURE_HOME=/home/creature` to `/etc/keeper.env` when no `CREATURE_HOME=` line is there, sets up the mirror account and its sshd block, records an `owner-update` event, and makes `events.db` and its `-wal`/`-shm` files readable by group `keeper` (never world). `update-keeper.sh` and `update-engine.sh` record `owner-update` events too.

Before an engine update, `deploy/trial-merge.sh <engine.bundle>` (as root on the Pi) tries the merge in a throwaway clone and prints `clean` or the conflicting paths. It does not see uncommitted changes in the living repo.

`update-keeper.sh` enables `keeper-sensors` (when its unit is installed) right after copying the new code to `/opt/keeper`, so a failed update followed by a reboot never starts it on old code.

`push.sh <pi-host> update` runs `trial-merge.sh` on the Pi first, after copying and before the update session. If it is not `clean`, push stops with the conflicting paths printed and nothing on the Pi changed. The creature's own commits are never overwritten: resolve the conflict in the export, then push again.

## Host sensors

`keeper-sensors` samples, read-only: processes, systemd units (system and the creature's user units), crontabs, listening ports and established connections, files changed under the creature's folders (`lstat`/`readdir` only, never content), and installed packages. It runs as `keeper` with one capability, `CAP_DAC_READ_SEARCH`, so it can read what the creature owns without being able to write anything; the unit is otherwise locked down (`ProtectSystem=strict`, no IP sockets, `CPUQuota=20%`, `MemoryMax=256M`). Its state is `/var/lib/keeper/sensors.db`.

Its cost: `systemctl show keeper-sensors -p CPUUsageNSec` gives total CPU in nanoseconds. Take it twice, an hour apart; the difference should be under 72 s (72000000000 ns), which is 2% of one core.

## Mirror

Setting up the off-box mirror is described in [mirror-setup.md](mirror-setup.md). `upgrade-host.sh` creates the `keeper-mirror` account and its sshd `Match` block. If `sshd_config` sets `AllowUsers`, it must include `keeper-mirror`, or the mirror cannot log in.
