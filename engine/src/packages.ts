import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";

// Packages of npm and PyPI that everyone here shares. They are fetched outside of here and can only be read; what this does is
// to ask for them, and to lead a folder of its own to them.
export type PackSet = { kind: "npm" | "python"; path: string; packages: string[]; more: number; scripts?: string[] };
export type PackageReply = { state: "ready" | "asked" | "fetching"; sets?: PackSet[] };

const isLink = (p: string): boolean => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
const there = (p: string): boolean => { try { fs.lstatSync(p); return true; } catch { return false; } };

/** Leads the folder to the packages: `node_modules` is a link, and `.venv` a Python that finds them. Says how to use them. */
export function wire(homeDir: string, folder: string | undefined, sets: PackSet[], venv = (dir: string) => { execFileSync("python3", ["-m", "venv", "--without-pip", dir], { timeout: 60_000, stdio: "pipe" }); }): string[] {
  const home = fs.realpathSync(homeDir), asked = path.resolve(home, (folder ?? ".").replace(/^~(?=\/|$)/, os.homedir()));
  fs.mkdirSync(asked, { recursive: true });
  const dir = fs.realpathSync(asked), out: string[] = [];
  if (dir !== home && !dir.startsWith(`${home}${path.sep}`)) throw new Error("folder must be in your home");
  // where it lives was made before there was such a folder
  if (sets.some((s) => !fs.existsSync(s.path))) throw new Error("They are here, but you can only see them after your next start. Rest with restart: true, then call use_packages with the same names again");
  for (const s of sets) {
    const names = `${s.packages.join(", ")}${s.more ? ` and ${s.more} that ${s.packages.length === 1 ? "it needs" : "they need"}` : ""}`;
    if (s.kind === "npm") {
      const at = path.join(dir, "node_modules");
      if (there(at) && !isLink(at)) throw new Error(`${at} is there already and is a folder of its own. Take another folder, or move that one away first`);
      fs.rmSync(at, { force: true });
      fs.symlinkSync(path.join(s.path, "node_modules"), at);
      out.push(`${names}: programs in ${dir} find them, as after npm install.`);
    } else {
      const at = path.join(dir, ".venv");
      if (!there(path.join(at, "bin", "python"))) venv(at);
      const lib = path.join(at, "lib"), py = fs.readdirSync(lib).find((n) => n.startsWith("python"));
      if (!py) throw new Error(`${at} is no folder of Python's. Take another folder`);
      fs.writeFileSync(path.join(lib, py, "site-packages", "shared-packages.pth"), `${path.join(s.path, "site")}\n`);
      out.push(`${names}: run your programs with ${path.join(at, "bin", "python")}.`);
    }
    if (s.scripts?.length) out.push(`${s.scripts.join(", ")} would run a script when installed. It was not run, so something may be missing there; try it before you count on it.`);
  }
  return out;
}

export function packagesTool(server: McpServer, homeDir: string, ask: (a: Record<string, unknown>) => Promise<PackageReply>, waits: string): void {
  server.registerTool("use_packages", {
    description: "Use packages from npm or PyPI in a folder of yours. Works without the internet, and is better than npm install or pip install with it: they are fetched once, kept with their exact versions, and shared by everyone here, so nobody can change them. Name all that the folder needs in one call, as another call takes the place of the one before. Your person may be asked first. No script of a package is run to install it, only finished packages of PyPI can be had, and versions younger than three days are passed over.",
    inputSchema: {
      npm: z.array(z.string()).max(20).optional().describe("names, with a version if you need a certain one: sharp, sharp@0.33.5, @scope/name@^2"),
      python: z.array(z.string()).max(20).optional().describe("names, with versions if you need certain ones: numpy, numpy==2.2.1, pillow>=11"),
      folder: z.string().optional().describe("the folder of the programs that use them, in your home; your home itself when you do not say"),
      why: z.string().min(1).max(500).describe("what you need them for, in a sentence or two; your person reads it if they are asked"),
    },
  }, async (a): Promise<CallToolResult> => {
    try {
      const r = await ask({ ...(a.npm?.length ? { npm: a.npm } : {}), ...(a.python?.length ? { python: a.python } : {}), why: a.why });
      const text = r.state === "ready" ? `Ready. ${wire(homeDir, a.folder, r.sets ?? []).join("\n")}`
        : r.state === "fetching" ? "They are being fetched, which can take some minutes. Go on with something else, then call use_packages with the same names again."
        : `${waits} After a yes, call use_packages with the same names again.`;
      return { content: [{ type: "text", text }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
