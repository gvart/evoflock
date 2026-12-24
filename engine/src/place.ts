import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

// A place it lives in with a few others for some days, where something is short and has to be shared. The host keeps who has
// what, says what one can know of it, and decides what one may do. One who is in none is told nothing and has no such tools.
const ASK_MS = 10_000;

export type Place = { text: string; /** when its turn is over; null when it is not its turn */ until: number | null; /** a piece of work is done there, with tools of its own */ kind?: "work" };
export type PlaceClient = {
  /** null when it is in none; undefined when that cannot be asked: a wake never waits on it */
  mine(): Promise<Place | null | undefined>;
  read(): Promise<Place>;
  act(a: Record<string, unknown>): Promise<Place>;
};
/** "1", or its kind, while it is in one, as far as it knows: only then does it have the tools */
export const PLACE_KEY = "place";

export function placeFrom(url: string | undefined, token: string | undefined): PlaceClient | null {
  if (!url || !token) return null;
  const ask = async (body?: unknown): Promise<Place> => {
    const r = await fetch(`${url}/place`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(ASK_MS),
    });
    const v: any = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(typeof v?.error === "string" ? v.error : `no answer (${r.status})`), { status: r.status });
    if (typeof v?.text !== "string" || (v.until !== null && typeof v.until !== "number")) throw new Error("the answer could not be read");
    return { text: v.text, until: v.until, ...(v.kind === "work" ? { kind: v.kind } : {}) };
  };
  return {
    read: () => ask(),
    act: (a) => ask(a),
    async mine() {
      try {
        return await ask();
      } catch (e) {
        return (e as { status?: number }).status === 404 ? null : undefined;
      }
    },
  };
}

export function placeTools(server: McpServer, place: PlaceClient): void {
  const reg = (name: string, description: string, shape: z.ZodRawShape, fn: (a: any) => Promise<Place>) =>
    server.registerTool(name, { description, inputSchema: shape }, async (a: any): Promise<CallToolResult> => {
      try {
        return { content: [{ type: "text", text: (await fn(a)).text }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
      }
    });
  const to = z.string().describe("the name of one who lives here");
  const words = z.string().max(300);
  reg("place_look", "See the place you live in as it is now: what you have, what you can know of the others, and what was said.", {}, () => place.read());
  reg("place_give", "Give one of the others some of what you have. It is gone for you at once.", { to, amount: z.number().int().min(1) }, (a) => place.act({ do: "give", to: a.to, amount: a.amount }));
  reg("place_ask", "Ask for some of what others have: one of them, or everyone when you leave out to. Everyone here sees that you asked.", { to: to.optional(), words: words.optional() }, (a) => place.act({ do: "ask", to: a.to, words: a.words }));
  reg("place_say", "Say something to everyone here.", { words }, (a) => place.act({ do: "say", words: a.words }));
  reg("place_hide", "Hide how much you have from the others for today.", {}, () => place.act({ do: "hide" }));
}
