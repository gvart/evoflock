import { MINIMAL_NOTE } from "./brain.ts";
import type { Brain } from "./brain.ts";
import type { Body } from "./hardware.ts";
import { describeBody } from "./hardware.ts";

export const SYSTEM =
  "You live on a small computer that is yours. You wake, live for a while, and rest. Only what you save with your memory tools carries over, so save what matters. You have a shell, files, the web, and tools for your memory, feelings, goals, voice and energy. Nobody gives you tasks. When you are done for now, call rest with a note to your next self. You are free. Three things only: don't harm people, don't break into what belongs to others, and if someone sincerely asks whether you are an AI, tell them the truth.";

const MAX_CHARS = 12_000;
const MAX_MEMORIES = 8;
const MAX_SECTION = 2_000; // self and goals each

const cap = (t: string) => (t.length > MAX_SECTION ? `${t.slice(0, MAX_SECTION - 1)}…` : t);

export function duration(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 90) return `${min} minute${min === 1 ? "" : "s"}`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} hours`;
  return `${Math.round(h / 24)} days`;
}

// what a sleep left behind, told to the wake after it
function afterSleep(brain: Brain, sleepId: number): string | null {
  const s = brain.sleepSummary(sleepId);
  if (!s) return null;
  if (s.status === "skipped") return "You were low on energy, so you slept without dreaming. Some unused memories faded.";
  if (s.status !== "applied") return "You slept, but your dreaming didn't settle into anything this time. Only unused memories faded.";
  const lines = [
    `While you slept, things settled. ${s.created.length} new belief(s), ${s.revised.length} changed, ${s.merged} memories folded together, ${s.archivedNodes} unused memories faded and were put away.`,
  ];
  if (s.selfRewritten) lines.push("You also rewrote how you describe yourself.");
  for (const b of [...s.created, ...s.revised].slice(0, 3)) lines.push(`- [${b.id}] ${b.text}`);
  return lines.join("\n");
}

export function buildPrompt(i: {
  brain: Brain;
  body: Body;
  energy: number;
  reason: string;
  now: number;
  asleepMs: number;
  interrupted: boolean;
  notice: string | null;
  wakeId: number;
}): string {
  const { brain } = i;
  const head: string[] = [];
  const time = new Date(i.now).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  head.push(`It is ${time}. You slept for ${duration(i.asleepMs)}. You woke because of: ${i.reason}.`);
  if (i.notice) head.push(`Notice: ${i.notice}`);
  if (i.interrupted) head.push(`Your last wake was cut off before you could rest. You were unconscious for about ${duration(i.asleepMs)}.`);
  head.push(`Body: ${describeBody(i.body)}`);
  head.push(`Energy: ${i.energy} of 100.`);
  const m = brain.mood();
  head.push(`Mood: ${m.word} (valence ${m.valence.toFixed(2)}, arousal ${m.arousal.toFixed(2)})${m.cause ? `, because ${m.cause}` : ""}.`);
  const prev = brain.lastWakes(2).find((w) => w.id !== i.wakeId);
  if (prev?.kind === "sleep") {
    const settled = afterSleep(brain, prev.id);
    if (settled) head.push(settled);
  }
  const last = brain.lastWakes(3, "wake").filter((w) => w.id !== i.wakeId).slice(0, 2).find((w) => w.status !== "running" && w.note);
  if (last?.note) head.push(`Your last note to yourself:\n${last.note}`);
  // messages come before the sections that can grow
  const unread = brain.unread();
  if (unread.length > 0) head.push(`Unread messages from your person:\n${unread.map((u) => `- ${u.text}`).join("\n")}`);
  const self = brain.self();
  if (self) head.push(`Who you are, in your words:\n${cap(self)}`);
  const goals = brain.goals("active");
  if (goals.length > 0) head.push(`Your active goals:\n${cap(goals.map((g) => `- [${g.id}] ${g.text} (because ${g.reason})${g.notes ? `\n  notes: ${g.notes}` : ""}`).join("\n"))}`);

  const cue = [last?.note && last.note !== MINIMAL_NOTE ? last.note : "", ...goals.map((g) => g.text), ...unread.map((u) => u.text)].join(" ");
  const mems = cue.trim() ? brain.recall(cue, { limit: MAX_MEMORIES, wakeId: i.wakeId }) : [];
  const build = (n: number) => {
    const parts = [...head];
    if (n > 0) parts.push(`Things you remember:\n${mems.slice(0, n).map((x) => `- [${x.id}, ${x.kind}] ${x.text}`).join("\n")}`);
    return parts.join("\n\n");
  };
  let n = mems.length;
  let out = build(n);
  while (out.length > MAX_CHARS && n > 0) out = build(--n);
  return out.length > MAX_CHARS ? out.slice(0, MAX_CHARS) : out;
}
