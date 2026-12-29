// What its person has switched off for it. The block itself is made from outside, where nothing here reaches: without the
// internet its packets go nowhere, and without commands this code is mounted so that it cannot be changed. Here it is
// only told, and not offered a tool that could do nothing. Whoever switches off its commands looks for this file.

export type Bounds = { internet: boolean; commands: boolean }; // whether it may use them

const WEB = ["WebFetch", "WebSearch"];
const FILES = ["Read", "Write", "Edit", "Glob", "Grep", "NotebookEdit"];

export function readBounds(env: NodeJS.ProcessEnv): Bounds {
  const off = (env.CREATURE_WITHOUT ?? "").split(",");
  return { internet: !off.includes("internet"), commands: !off.includes("commands") };
}

/** Claude Code's options for it. Without commands it gets a list of all it may use: a tool that comes with a later version is not on it. */
export function claudeTools(b: Bounds): string[] {
  if (!b.commands) return ["--tools", [...FILES, ...(b.internet ? WEB : [])].join(",")];
  return b.internet ? [] : ["--disallowedTools", WEB.join(",")];
}

/** The same for Pi, whose list names the tools of servers too. */
export const piTools = (b: Bounds): string[] => (b.commands ? [] : ["--tools", "read,write,edit,ls,mcp__*"]);

const HAS = "You have a shell, files, the web, and tools ";
/** The same text, for one that does not have all of it. */
export function withBounds(system: string, b: Bounds): string {
  if (b.internet && b.commands) return system;
  const has = [b.commands ? "a shell" : "", "files", b.internet ? "the web" : ""].filter(Boolean);
  return system.replace(HAS, `You have ${has.length > 1 ? `${has.join(", ")}, and tools ` : `${has[0]} and tools `}`);
}

/** Told in every wake: it would look for what is broken. */
export function boundsLine(b: Bounds): string | undefined {
  if (b.internet && b.commands) return undefined;
  const out: string[] = [];
  if (!b.internet) out.push(`You have no internet: pages, downloads and accounts elsewhere can't be reached. What your person connected for you still works${b.commands ? ", and packages of npm and PyPI come with use_packages" : ""}.`);
  if (!b.commands) out.push("You have no shell and can't start programs, and your own code can't be changed. You can read and write files.");
  return `Your person switched this off for you. Nothing is broken, and nothing you do here changes it. ${out.join(" ")} If your work needs it, ask your person.`;
}
