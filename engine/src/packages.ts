import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";

// Packages of npm and PyPI that everyone here shares. They are fetched outside of here and can only be read; what this does is
// to ask for them, and to lead a folder of its own to them.
export type PackSet = { kind: "npm" | "python" | "browser" | "voice"; path: string; packages: string[]; more: number; scripts?: string[]; voice?: { id: string; name: string; language: string; speaker?: number; credit?: string } };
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
    } else if (s.kind === "browser") out.push(`${s.packages.join(", ")}: start it with ${browserAt(s.path, os.homedir())}. It needs --headless=new, as there is no screen here. For puppeteer-core or playwright-core, which come with use_packages, give that path as executablePath.`);
    else {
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

/** A program that starts the shared browser with its own libraries and fonts. The container is what keeps it apart: the browser's own
 *  walls need rights that nobody has in there. */
export function browserAt(set: string, home: string): string {
  const at = path.join(home, ".local", "bin", "chromium"), r = path.join(set, "browser"), fonts = path.join(home, ".config", "shared-browser-fonts.conf"), mark = "# made by use_packages";
  if (there(at) && !fs.readFileSync(at, "utf8").includes(mark)) throw new Error(`${at} is there already and was not made by this. Move it away first`);
  for (const f of [at, fonts]) fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(fonts, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><include ignore_missing="yes">/etc/fonts/conf.d</include><dir>/usr/share/fonts</dir><dir>${r}/fonts</dir><dir>${home}/.fonts</dir><dir>${home}/.local/share/fonts</dir><cachedir>${home}/.cache/fontconfig</cachedir></fontconfig>\n`);
  fs.writeFileSync(`${at}.new`, `#!/bin/sh\n${mark}\nexport LD_LIBRARY_PATH='${r}/lib' FONTCONFIG_FILE='${fonts}'\nexec '${r}/chromium/chromium' --no-sandbox --disable-dev-shm-usage --disable-gpu "$@"\n`, { mode: 0o755 });
  fs.renameSync(`${at}.new`, at);
  return at;
}

export function packagesTool(server: McpServer, homeDir: string, ask: (a: Record<string, unknown>) => Promise<PackageReply>, waits: string): void {
  server.registerTool("use_packages", {
    description: "Use packages from npm or PyPI in a folder of yours. Works without the internet, and is better than npm install or pip install with it: they are fetched once, kept with their exact versions, and shared by everyone here, so nobody can change them. Name all that the folder needs in one call, as another call takes the place of the one before. Your person may be asked first. No script of a package is run to install it, only finished packages of PyPI can be had, and versions younger than three days are passed over.",
    inputSchema: {
      npm: z.array(z.string()).max(20).optional().describe("names, with a version if you need a certain one: sharp, sharp@0.33.5, @scope/name@^2"),
      python: z.array(z.string()).max(20).optional().describe("names, with versions if you need certain ones: numpy, numpy==2.2.1, pillow>=11"),
      browser: z.boolean().optional().describe("true for the browser Chromium, to look at pages, try them and film them; in a call of its own. Your person is asked once for the home, as it is large. It opens what you can reach: without the internet only your own pages"),
      folder: z.string().optional().describe("the folder of the programs that use them, in your home; your home itself when you do not say"),
      why: z.string().min(1).max(500).describe("what you need them for, in a sentence or two; your person reads it if they are asked"),
    },
  }, async (a): Promise<CallToolResult> => {
    try {
      const r = await ask({ ...(a.npm?.length ? { npm: a.npm } : {}), ...(a.python?.length ? { python: a.python } : {}), ...(a.browser ? { browser: true } : {}), why: a.why });
      const text = r.state === "ready" ? `Ready. ${wire(homeDir, a.folder, r.sets ?? []).join("\n")}`
        : r.state === "fetching" ? "They are being fetched, which can take some minutes. Go on with something else, then call use_packages with the same names again."
        : `${waits} After a yes, call use_packages with the same names again.`;
      return { content: [{ type: "text", text }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
