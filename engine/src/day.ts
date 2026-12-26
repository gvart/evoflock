import type { Brain, Goal } from "./brain.ts";
import { clockAt } from "./lifespan.ts";

// What each part of its day is for, being on call, and the work its person gave it.
// Whoever wakes it looks for this file: an engine without it knows none of these.

export const KINDS = ["sleep", "rest", "work", "anything"] as const;
/** What a part of the day is for. */
export type Kind = (typeof KINDS)[number];
export const isKind = (v: unknown): v is Kind => (KINDS as readonly unknown[]).includes(v);

const WORK = "work"; // state: the ids of the goals that are work, as a list
const TASK_TAKEN = "taskTaken"; // state

function workIds(brain: Brain): number[] {
  try {
    const v: unknown = JSON.parse(brain.state(WORK) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => Number.isInteger(x)) : [];
  } catch {
    return [];
  }
}
/** A goal its person asked for is work. */
export const markWork = (brain: Brain, goal: number): void => brain.setState(WORK, JSON.stringify([...new Set([...workIds(brain), goal])]));
/** Its work that is not done or dropped. */
export function workNow(brain: Brain): Goal[] {
  const ids = new Set(workIds(brain));
  return ids.size ? brain.goals("active").filter((g) => ids.has(g.id)) : [];
}
/** The task it was given at its birth becomes a goal, once. */
export function takeTask(brain: Brain, task: string | undefined, wakeId: number): void {
  if (task === undefined || brain.state(TASK_TAKEN) === "1") return;
  markWork(brain, brain.setGoal(task, "the person who made you gave you this to do", wakeId).id);
  brain.setState(TASK_TAKEN, "1");
}

const list = (work: Goal[]) => work.map((g) => `[${g.id}] ${JSON.stringify(g.text.length > 300 ? `${g.text.slice(0, 299)}…` : g.text)}`).join(", ");

/** What this part of the day is for, as a wake in it is told. */
export function kindLine(kind: Kind, until: number, zone: string, work: Goal[], projects = false, jobs = false): string | null {
  if (jobs) return `${kind === "work" ? "This is your time for work" : kind === "rest" ? "This is your free time" : "This time is yours to fill"}, until ${clockAt(until, zone)}. The jobs your person gave you come first all the same. After that ${kind === "work" ? "go on with other work, or rest" : "it is yours"}.`;
  const end = `until ${clockAt(until, zone)}`;
  if (kind === "work") {
    return work.length
      ? `This is your time for work, ${end}. Your person gave you this to do, kept in your goals: ${list(work)}. Go on with it${projects ? ", and with the steps that are yours in a project," : ""} before anything else, and mark a goal done when it is.`
      : projects ? `This is your time for work, ${end}. If a step of a project is yours to do now, go on with that before anything else. If your person asked you for something, do that too. If there is nothing to do, do what you like, or rest.`
      : `This is your time for work, ${end}. If your person asked you for something, in a message or a room, do that. If there is nothing to do, do what you like, or rest.`;
  }
  if (kind === "rest") return `This is your free time, ${end}. No work is asked of you now${work.length || projects ? ", and what your person gave you can wait" : ""}. Talk with others, look at the boards, draw or build something, or go on with something of your own.`;
  if (kind === "anything") return `This time is yours to fill, ${end}: ${work.length || projects ? "work, " : ""}something of your own, others, or rest.`;
  return null;
}

export const ON_CALL =
  "You are on call: no clock wakes you, only a message from your person. Do what they ask, tell them what came of it, and rest. You then sleep until they write again, however long you say you want to rest.";

/** With the line above, for one that is in a project with others. */
export const ON_CALL_PROJECT = " A step of a project that you can begin wakes you too, and you go on waking until you have handed it in.";

/** With the first line, for one that has a job. */
export const ON_CALL_JOB = " So does a job your person gives you, and you go on waking until you have handed it in or asked them something.";

/** Told at its birth, with the task it was given. */
export const taskLine = (work: Goal[]): string => `Your person has something for you to do, kept in your goals: ${list(work)}. Mark it done when it is.`;
