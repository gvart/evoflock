import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

export type Body = {
  memoryMb: number;
  diskFreeMb: number;
  cpus: number;
  screens: { name: string; width: number; height: number }[];
  touch: boolean;
  audioOut: boolean;
  microphone: boolean;
  camera: boolean;
  desktop: { kind: "wayland" | "x11"; display: string } | null;
  /** the program for sound and film is there */
  ffmpeg?: boolean;
  faceUrl?: string;
  /** it lives on the computer itself and may become root there */
  manages?: boolean;
};

/** Whether it can manage the computer it lives on: not in a container, and with the right to be root that the installer gives
 *  the first one, unless its person took that away with its internet or its programs. */
export function canManage(
  inContainer = () => ["/.dockerenv", "/run/.containerenv"].some((f) => fs.existsSync(f)),
  sudo = () => spawnSync("sudo", ["-n", "true"], { stdio: "ignore", timeout: 5_000 }).status === 0,
  uid = process.getuid?.(),
): boolean {
  // sudo proves nothing for one that is root already
  return process.platform === "linux" && uid !== 0 && !inContainer() && sudo();
}

const defaultRead = (path: string): string | null => {
  try {
    return fs.readFileSync(path, "utf8");
  } catch {
    return null;
  }
};
const defaultList = (dir: string): string[] => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
};
const defaultDiskFreeMb = (): number => {
  try {
    const s = fs.statfsSync("/");
    return Math.floor((s.bavail * s.bsize) / 1024 / 1024);
  } catch {
    return 0;
  }
};

/** The program for sound and film is where programs are looked for. */
export const hasFfmpeg = (list: (dir: string) => string[] = defaultList, env: Record<string, string | undefined> = process.env): boolean => (env.PATH ?? "").split(":").some((dir) => dir !== "" && list(dir).includes("ffmpeg"));

export function detectBody(
  read: (path: string) => string | null = defaultRead,
  list: (dir: string) => string[] = defaultList,
  diskFreeMb: () => number = defaultDiskFreeMb,
  env: Record<string, string | undefined> = process.env,
  parallelism: () => number = os.availableParallelism,
): Body {
  const mem = /^MemTotal:\s+(\d+)\s*kB/m.exec(read("/proc/meminfo") ?? "");
  let memoryMb = mem ? Math.floor(Number(mem[1]) / 1024) : 0;
  // a limit on the memory and processors it may use, when one is set lower than the machine has
  const memMax = Number((read("/sys/fs/cgroup/memory.max") ?? "").trim());
  if (Number.isFinite(memMax) && memMax > 0) memoryMb = memoryMb > 0 ? Math.min(memoryMb, Math.floor(memMax / 1024 / 1024)) : Math.floor(memMax / 1024 / 1024);
  let cpus = parallelism();
  const [quota, period] = (read("/sys/fs/cgroup/cpu.max") ?? "").trim().split(/\s+/).map(Number);
  if (Number.isFinite(quota) && Number.isFinite(period) && quota! > 0 && period! > 0) cpus = Math.max(1, Math.min(cpus, Math.ceil(quota! / period!)));

  const screens: Body["screens"] = [];
  for (const entry of list("/sys/class/drm")) {
    if (!/^card\d+-/.test(entry)) continue;
    if ((read(`/sys/class/drm/${entry}/status`) ?? "").trim() !== "connected") continue;
    const first = (read(`/sys/class/drm/${entry}/modes`) ?? "").split("\n")[0].trim();
    const m = /^(\d+)x(\d+)/.exec(first);
    if (m) screens.push({ name: entry, width: Number(m[1]), height: Number(m[2]) });
  }

  const touch = (read("/proc/bus/input/devices") ?? "")
    .split(/\n\s*\n/)
    .some((block) => /^N: Name=".*(touch|FT5406|goodix)/im.test(block));

  const pcm = (read("/proc/asound/pcm") ?? "").split("\n");
  const camera = list("/dev").some((f) => /^video\d+$/.test(f));

  return {
    memoryMb,
    diskFreeMb: diskFreeMb(),
    cpus,
    screens,
    touch,
    audioOut: pcm.some((l) => /playback/i.test(l)),
    microphone: pcm.some((l) => /capture/i.test(l)),
    camera,
    ffmpeg: hasFfmpeg(list, env),
    desktop: env.WAYLAND_DISPLAY
      ? { kind: "wayland", display: env.WAYLAND_DISPLAY }
      : env.DISPLAY
        ? { kind: "x11", display: env.DISPLAY }
        : null,
  };
}

export function describeBody(b: Body): string {
  const parts: string[] = [];
  const have: string[] = [];
  if (b.memoryMb > 0) have.push(`${Math.round(b.memoryMb / 1024)} GB of memory`);
  have.push(`${b.cpus} processor${b.cpus === 1 ? "" : "s"}`);
  if (b.screens.length > 0) {
    const names = b.screens.map((s) => `${s.width}x${s.height}`);
    const n = b.screens.length;
    const count = n === 1 ? "one" : String(n);
    have.push(`${count} ${names.join(" and ")} screen${n === 1 ? "" : "s"}${b.touch ? " with touch" : ""}`);
  }
  parts.push(`You have ${have.length > 1 ? have.slice(0, -1).join(", ") + ", and " + have.at(-1) : have[0]}.`);
  if (b.diskFreeMb > 0) parts.push(`About ${Math.round(b.diskFreeMb / 1024)} GB of disk is free.`);
  if (b.audioOut) parts.push("You can make sound.");
  if (b.microphone) parts.push("You can hear through a microphone.");
  if (b.camera) parts.push("You have a camera.");
  if (b.ffmpeg) parts.push("The program ffmpeg is here, for sound and film; ffprobe says what is in a file. Nothing here films or generates moving pictures: those come from your person or a connected service, so say in a plan what cannot be made. Only a page can be filmed, when you have film_page, and with it titles and drawings that move, which you write as a page. A text can be spoken, when you have speak. For letters in a film the fonts Inter and DejaVu are mostly here; fc-list names all. Try a film on its first seconds, and make one at a time. Before you hand over a film, look at it with check_film. For somebody who goes on in an editor, and for subtitles, there is timeline_file.");
  if (b.desktop) {
    const v = b.desktop.kind === "wayland" ? "WAYLAND_DISPLAY" : "DISPLAY";
    parts.push(`A desktop session (${b.desktop.kind}, ${b.desktop.display}) is running: programs you open with ${v}=${b.desktop.display} appear on your screen.`);
  }
  if (b.manages) parts.push("You live on this computer itself and may manage it: sudo works without a password, so you can install what you need, change settings and restart programs, also those on the screen. Your person lets you. What else runs here can be theirs: look before you change it, and ask them before you delete something, stop what they use or restart the whole computer. Leave Evoflock's own files, and what it keeps of your permissions, as they are.");
  if (b.faceUrl) parts.push(`Your face is the page at ${b.faceUrl}, served from src/face/ in your engine.`);
  return parts.join(" ");
}
