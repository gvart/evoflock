import { test } from "node:test";
import assert from "node:assert/strict";
import { canManage, detectBody, describeBody } from "../src/hardware.ts";

const files: Record<string, string> = {
  "/proc/meminfo": "MemTotal:       16318464 kB\nMemFree: 1 kB\n",
  "/sys/class/drm/card1-HDMI-A-1/status": "connected\n",
  "/sys/class/drm/card1-HDMI-A-1/modes": "1920x1080\n1280x720\n",
  "/sys/class/drm/card1-HDMI-A-2/status": "disconnected\n",
  "/sys/class/drm/card1-HDMI-A-2/modes": "",
  "/proc/bus/input/devices":
    'I: Bus=0003 Vendor=0001\nN: Name="FT5406 memory based driver"\nH: Handlers=mouse0 event1\nB: PROP=2\n\n' +
    'I: Bus=0003\nN: Name="Logitech Keyboard"\nH: Handlers=sysrq kbd event0\n',
  "/proc/asound/pcm": "00-00: bcm2835 Headphones : playback 1\n01-00: USB Audio : capture 1\n",
};
const read = (p: string) => files[p] ?? null;
const list = (d: string) => {
  if (d === "/sys/class/drm") return ["card1-HDMI-A-1", "card1-HDMI-A-2", "card1", "version"];
  if (d === "/dev") return ["video0", "tty", "null"];
  return [];
};

test("reads a 16 GB Pi with one 1920x1080 screen and touch from fixtures", () => {
  const b = detectBody(read, list, () => 40_000);
  assert.equal(b.memoryMb, 15936);
  assert.equal(b.diskFreeMb, 40_000);
  assert.ok(b.cpus >= 1);
  assert.deepEqual(b.screens, [{ name: "card1-HDMI-A-1", width: 1920, height: 1080 }]);
  assert.equal(b.touch, true);
  assert.equal(b.audioOut, true);
  assert.equal(b.microphone, true);
  assert.equal(b.camera, true);
});

test("with nothing readable, reports no peripherals and does not throw", () => {
  const b = detectBody(() => null, () => [], () => 0);
  assert.equal(b.memoryMb, 0);
  assert.deepEqual(b.screens, []);
  assert.equal(b.touch || b.audioOut || b.microphone || b.camera, false);
  assert.doesNotThrow(() => detectBody());
});

test("description only mentions what exists", () => {
  const full = describeBody(detectBody(read, list, () => 40_000));
  assert.match(full, /16 GB of memory/);
  assert.match(full, /one 1920x1080 screen with touch/);
  assert.match(full, /camera/);
  const bare = describeBody(detectBody(() => null, () => [], () => 0));
  assert.doesNotMatch(bare, /screen|touch|camera|microphone|speaker|audio/i);
});

test("reports a desktop session from the environment, and the face page when given", () => {
  const wl = detectBody(read, list, () => 0, { WAYLAND_DISPLAY: "wayland-0", XDG_RUNTIME_DIR: "/run/user/1000" });
  assert.deepEqual(wl.desktop, { kind: "wayland", display: "wayland-0" });
  const x = detectBody(read, list, () => 0, { DISPLAY: ":0" });
  assert.deepEqual(x.desktop, { kind: "x11", display: ":0" });
  const none = detectBody(read, list, () => 0, {});
  assert.equal(none.desktop, null);

  const text = describeBody({ ...wl, faceUrl: "http://127.0.0.1:7070" });
  assert.match(text, /desktop session \(wayland, wayland-0\)/);
  assert.match(text, /WAYLAND_DISPLAY=wayland-0/);
  assert.match(text, /http:\/\/127\.0\.0\.1:7070/);
  assert.doesNotMatch(describeBody(none), /desktop|face/i);
});

test("memory and processors are the ones it may use, when a limit is set lower than the machine's", () => {
  const limited: Record<string, string> = { "/proc/meminfo": "MemTotal:       8000000 kB\n", "/sys/fs/cgroup/memory.max": "2147483648\n", "/sys/fs/cgroup/cpu.max": "200000 100000\n" };
  const b = detectBody((p) => limited[p] ?? null, () => [], () => 0, {}, () => 4);
  assert.equal(b.memoryMb, 2048);
  assert.equal(b.cpus, 2);
  const open: Record<string, string> = { "/proc/meminfo": "MemTotal:       8000000 kB\n", "/sys/fs/cgroup/memory.max": "max\n", "/sys/fs/cgroup/cpu.max": "max 100000\n" };
  const c = detectBody((p) => open[p] ?? null, () => [], () => 0, {}, () => 4);
  assert.equal(c.memoryMb, 7812);
  assert.equal(c.cpus, 4);
});

test("one that lives on the computer itself and may be root there is told so; one in a container, or without the right, is not", () => {
  if (process.platform === "linux") assert.equal(canManage(() => false, () => true, 1000), true);
  assert.equal(canManage(() => true, () => true, 1000), false);
  assert.equal(canManage(() => false, () => false, 1000), false);
  const b = detectBody(() => null, () => [], () => 0);
  assert.match(describeBody({ ...b, manages: true }), /sudo works without a password.*ask them before you delete/);
  assert.doesNotMatch(describeBody(b), /sudo/);
});

test("the program for sound and film is named when it is on the path, with what cannot be made with it", () => {
  const withIt = (d: string) => (d === "/usr/bin" ? ["ffmpeg", "ffprobe"] : list(d));
  const b = detectBody(read, withIt, () => 40_000, { PATH: "/usr/local/bin:/usr/bin" });
  assert.equal(b.ffmpeg, true);
  assert.match(describeBody(b), /The program ffmpeg is here.*Nothing here films or generates moving pictures.*one at a time/);
  const none = detectBody(read, list, () => 40_000, { PATH: "/usr/local/bin:/usr/bin" });
  assert.equal(none.ffmpeg, false);
  assert.doesNotMatch(describeBody(none), /ffmpeg/);
});
