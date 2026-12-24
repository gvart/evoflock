import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { Place, PlaceClient } from "./place.ts";

// A place where a piece of work is done, alone or with a few others: there is one paper, and whoever's turn it is can change
// it. The host keeps the paper and what was said. It looks for this file: an engine without it has no such tools.

export const MAX_PAPER = 12_000;

export function workTools(server: McpServer, place: PlaceClient): void {
  const reg = (name: string, description: string, shape: z.ZodRawShape, fn: (a: any) => Promise<Place>) =>
    server.registerTool(name, { description, inputSchema: shape }, async (a: any): Promise<CallToolResult> => {
      try {
        return { content: [{ type: "text", text: (await fn(a)).text }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
      }
    });
  reg("work_look", "See the work as it is now: what is wanted, what is on the paper, and what was said.", {}, () => place.read());
  reg("work_write", "Put the result on the paper. It replaces all that stands there, so write the whole of it, with the parts of others that should stay.", { text: z.string().min(1).max(MAX_PAPER) }, (a) => place.act({ do: "write", text: a.text }));
  reg("work_say", "Say something to those who work on it with you. It is not part of the result.", { words: z.string().min(1).max(500) }, (a) => place.act({ do: "say", words: a.words }));
  reg("work_ready", "Say that the paper is ready as it stands. The work is over when everyone has said so; when somebody changes the paper after that, it has to be said again.", {}, () => place.act({ do: "ready" }));
}
