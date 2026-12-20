# Setting up the Pi

These are the owner's steps, in order. Everything runs from the Mac except where it says "on the Pi".

## 1. Flash the OS

1. In Raspberry Pi Imager choose **Raspberry Pi OS (64-bit)**, the Desktop version (it uses the labwc Wayland desktop).
2. In the Imager's settings: set a hostname (for example `creature-pi`), create **your own** admin user (not `creature`; install.sh makes that one), turn on SSH with your public key, and set Wi-Fi if you need it.
3. Boot the Pi with a screen attached.

## 2. SSH

From the Mac: `ssh <you>@creature-pi.local`. If that works, you're done here. Every later step uses `<pi-host>` for that address.

## 3. Network separation (spec section 12)

Put the Pi on its own network (a guest network or VLAN) so that it **can't** reach your other home devices, while your devices **can** still open connections to it (port 22 for SSH and 8080 for the observatory). If your router can't do one-way access, join the Pi's network from the Mac when you need it. Never leave your own logins, cards or keys on the Pi.

## 4. Make the token

On any machine where you're logged in to Claude Code with your **personal plan**, run:

```
claude setup-token
```

Copy the token. Use it only for the Pi, and revoke it if anything looks wrong.

## 5. Install

From the repo on the Mac:

```
deploy/push.sh <pi-host>
```

This exports the engine (without tests, neutral author `maker`, tag `last-good`), checks the export for disclosure words, copies `deploy/`, `keeper/` and `engine.bundle` to `/tmp/creature-deploy` on the Pi, and runs `install.sh` there with sudo. It asks for:

- the token (not shown as you type; asked only the first time). It goes into `/etc/creature.env`, readable by root only.
- an observatory password, twice (not shown). Only its scrypt hash is stored, in `/etc/keeper-web.env`.

Running it again is safe. It never touches an existing `brain.db` or `events.db`, and never replaces the engine once it is there.

What it sets up:

| What | Where |
|---|---|
| Engine (git repo, owned by `creature`) | `/home/creature/engine` |
| Creature's working folder | `/home/creature/home` |
| Brain, journal, control | `/var/lib/creature` (owner `creature`) |
| Events, screenshots, backups | `/var/lib/keeper` (owner `keeper`, mode 0750) |
| Screenshot drop folder | `/var/lib/keeper-shot-drop` (`keeper:creature`, mode 2770) |
| Keeper code | `/opt/keeper` (`root:keeper`, mode 0750) |
| Services | `creature`, `keeper-recorder`, `keeper-helper`, `keeper-web` |
| Engine updater | `/usr/local/sbin/update-engine` |
| Desktop autologin as `creature` | `/etc/lightdm/lightdm.conf.d/50-creature-autologin.conf` |
| Kiosk (Chromium on the face, http://127.0.0.1:7070) | `/home/creature/.config/autostart/creature-face.desktop` |

The kiosk uses the XDG autostart folder, which Raspberry Pi OS's labwc session runs through `lxsession-xdg-autostart` from `/etc/xdg/labwc/autostart`. A `~/.config/labwc/autostart` file is not used, because it would replace the system one (panel and desktop). Daily brain backups run inside `keeper-helper`, so there is no backup timer.

`creature.service` stays **disabled** until birth. Re-running install.sh after birth leaves it enabled.

## 6. Probe

On the Pi, run the probe with your personal token (Task 11 step 5), fill in `docs/probe-results.md`, and set `utilizationScale`. If it is still unknown, leave it `null`.

## 7. Checks before birth

With the fake adapter and a throwaway data folder (never `/var/lib/creature`):

```
sudo -u creature env CREATURE_FAKE=1 CREATURE_DATA=/tmp/throwaway node /home/creature/engine/src/main.ts
```

Check: the kiosk shows the face, screenshots appear in `/var/lib/keeper/screenshots` while it is awake (if not, check `WAYLAND_DISPLAY` in `/etc/keeper-recorder.env` against `ls /run/user/$(id -u creature)`), the services come back after a reboot, a deliberately broken engine is rolled back, and restore works. Delete only `/tmp/throwaway` afterwards.

## 8. Birth

```
sudo systemctl enable --now creature.service
```

The observatory is at `http://<pi-host>:8080`.

## Later: engine updates

```
deploy/push.sh <pi-host> update "why this change"
```

Before birth (creature.service not enabled) it only merges: no pause, notice or restart. After birth it pauses the creature, backs up its brain, commits any uncommitted edits the creature made to its engine (author `creature`, so nothing is lost), merges the new export as the `creature` user, and on a conflict aborts, resumes and tells you. On success the creature gets a notice of what changed and why, and restarts (`try-restart`). Keep the export folder (`~/.cache/creature-export/engine`, or `$EXPORT_DIR`): updates build on its history.
