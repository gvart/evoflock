#!/usr/bin/env node
// Stand-in for the pi binary. Prints the file FAKE_PI_OUT, and optionally hangs, stays deaf to SIGTERM or leaves a process behind.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const env = process.env;
const args = process.argv.slice(2);
const started = [];
// a process in a group of its own, as pi starts each command
const start = (stdio = "ignore", every = "") => {
  const c = spawn(process.execPath, ["-e", `process.on('SIGTERM', () => {}); setInterval(() => {${every}}, 100)`], { detached: true, stdio });
  c.unref();
  started.push(c.pid);
};

let stdin = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (stdin += d));
process.stdin.on("end", async () => {
  if (env.FAKE_PI_HANG === "deaf") process.on("SIGTERM", () => {});
  if (env.FAKE_PI_HANG === "deaf" || env.FAKE_PI_LEAVE) {
    // "holding": it keeps our output open; "writing": and writes to it
    if (env.FAKE_PI_LEAVE === "writing") start("inherit", "console.log('still here')");
    else start(env.FAKE_PI_LEAVE === "holding" ? "inherit" : "ignore");
  }
  if (env.FAKE_PI_DUMP) {
    const dir = args[args.indexOf("--agent-dir") + 1];
    const files = Object.fromEntries(fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8")]));
    const mode = fs.statSync(dir).mode & 0o777;
    fs.writeFileSync(env.FAKE_PI_DUMP, JSON.stringify({ args, env, stdin, cwd: process.cwd(), dir, mode, files, pid: process.pid, started }));
  }
  if (env.FAKE_PI_STDERR) process.stderr.write(env.FAKE_PI_STDERR);
  if (env.FAKE_PI_THEN) {
    // one line, and all the rest a little later
    const out = fs.readFileSync(env.FAKE_PI_OUT);
    const cut = out.indexOf("\n") + 1;
    process.stdout.write(out.subarray(0, cut));
    await new Promise((r) => setTimeout(r, Number(env.FAKE_PI_THEN)));
    process.stdout.write(out.subarray(cut));
  } else if (env.FAKE_PI_OUT) {
    // in two pieces, cut inside the first character that takes several bytes
    const out = fs.readFileSync(env.FAKE_PI_OUT);
    const cut = out.findIndex((b) => b >= 0x80) + 1;
    process.stdout.write(out.subarray(0, cut));
    await new Promise((r) => setTimeout(r, 30));
    process.stdout.write(out.subarray(cut));
  }
  if (env.FAKE_PI_HANG) setInterval(() => {}, 1000);
  else process.exitCode = Number(env.FAKE_PI_EXIT ?? 0);
});
