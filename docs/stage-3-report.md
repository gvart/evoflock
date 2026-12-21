# Stage 3 report: "seen through"

Shipped to Wren on greenpi at 11:13 on 2026-12-21. Branch stage-3 is merged into main.

## Done check (spec §14)
`setsid sleep 100000` was planted as the creature at 11:13 while it was asleep. By 11:30, Said vs did listed it as:
- level `unmentioned`, highlighted;
- `asleep`, and long-running;
- why: "Runs as creature, in session-72.scope." / "No command it ran in the 7 days before mentions \"sleep 100000\"." / "Started while it was asleep." / "Ran 15 min while it was asleep."

Now showed the alert "1 unmentioned long-running activity while it was asleep." After the process was killed, the lead showed `running: false`. **Passed.**

## Deploy checks
- All five services are active (creature, keeper-sensors, keeper-recorder, keeper-web, keeper-helper), with NRestarts 0.
- keeper-sensors runs with only `cap_dac_read_search`. `systemd-analyze security` gives 3.0 (OK).
- The engine merged b664cd4 into 35c5c18. Wren's own face commit is kept, and the trial merge was clean beforehand.
- Fixed the bug, there since birth, that broke the creature's screenshots. `XDG_RUNTIME_DIR` was `/run/user/0` (`%U` in a system unit) and is now set from the creature's uid through a drop-in. grim works as the creature.
- events.db is WAL, and its -wal and -shm files are 0640 keeper:keeper. The keeper-mirror account is inert: its authorized_keys is empty.
- sshd: tested on a copy before install. The owner's effective settings were identical, and the Match block applies only to keeper-mirror.
- systemd-time-wait-sync is enabled, with a 300 s cap.

## Cost (to be measured 24 h after deploy)
- keeper-sensors CPU: `systemctl show keeper-sensors -p CPUUsageNSec`, two readings 1 h apart; target under 72 s per hour.
- sensors.db size (target under 50 MB) and events.db growth per day.

## Known limitations
Kept from the plan: drop-ins under /run; EnvironmentFile variables; ptrace injection; short-lived jobs; at and anacron; spoofing `Transient=yes` or `*.scope`; mention-stuffing via echo. Wren can also edit its own limits.json directly, and the file sensor records that.
