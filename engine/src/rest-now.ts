import fs from "node:fs";
import path from "node:path";

export type RestNow = { at: number; /** without the time to finish */ now: boolean };

// control/rest-now ({ at, now? }), written on the host by one who may send it to rest. Read once: it is used up at once.
// null: not there, or not to be read. The host looks for this file before it asks for a stop at once.
export function takeRestNow(ctl: string): RestNow | null {
  const file = path.join(ctl, "rest-now");
  if (!fs.existsSync(file)) return null;
  let v: any = null;
  try {
    v = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // half written, or not ours
  }
  fs.rmSync(file, { force: true });
  return typeof v?.at === "number" && Number.isFinite(v.at) ? { at: v.at, now: v.now === true } : null;
}
