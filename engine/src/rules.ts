import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { atMost } from "./at-most.ts";
import type { Brain } from "./brain.ts";

// What it wants to hold to in every wake. A memory comes back only when something brings it to mind, and a note lasts until
// the next one: a rule is told each time, whole. So there are few of them, and they are short.

/** state: its rules, as a list of { id, text } */
export const RULES_KEY = "rules";
export const MAX_RULES = 20;
export const MAX_RULE = 200;

export type Rule = { id: number; text: string };

export function readRules(v: string | null): Rule[] {
  try {
    const l: unknown = JSON.parse(v ?? "[]");
    return Array.isArray(l) ? l.filter((r): r is Rule => Number.isInteger(r?.id) && typeof r?.text === "string" && r.text !== "") : [];
  } catch {
    return [];
  }
}

const plain = (s: string) => s.replace(/\s+/g, " ").trim();
const line = (r: Rule) => `${r.id}. ${r.text}`;

/** Told in every wake, while it has any. */
export const rulesText = (l: Rule[]): string => `Your standing rules, which you wrote down to hold to in every wake:\n${l.map(line).join("\n")}`;

/** `same` throws where who it is must not change. */
export function rulesTool(server: McpServer, brain: Brain, same: () => void): void {
  server.registerTool("standing_rules", {
    description:
      `Your standing rules: what should hold in every wake from now on, such as how your person wants something done each time, or a mistake you don't want to make again. They are told to you whole each time you wake, while a memory only comes back when something brings it to mind. Keep them few and short: up to ${MAX_RULES}, of up to ${MAX_RULE} characters. ` +
      "add: a new one, in text. change: other words for one, by its number. drop: one that no longer holds. list: all of them. What matters only for a while belongs in your note when you rest.",
    inputSchema: { do: z.enum(["add", "change", "drop", "list"]), id: z.number().int().optional().describe("for change and drop: its number"), text: atMost(MAX_RULE).optional().describe("for add and change") },
  }, async (a): Promise<CallToolResult> => {
    try {
      let l = readRules(brain.state(RULES_KEY));
      if (a.do !== "list") {
        same();
        const text = plain(a.text ?? "");
        if (a.do !== "drop" && !text) throw new Error("say the rule in text");
        if (a.do !== "add" && !l.some((r) => r.id === a.id)) throw new Error(`you have no rule with that number.${l.length ? ` They are ${l.map((r) => r.id).join(", ")}` : ""}`);
        if (a.do !== "drop" && l.some((r) => r.id !== a.id && r.text.toLowerCase() === text.toLowerCase())) throw new Error("you have this rule already");
        if (a.do === "add") {
          if (l.length >= MAX_RULES) throw new Error(`you have ${MAX_RULES} rules, and that is the most: drop one, or put two into one with change`);
          l = [...l, { id: Math.max(0, ...l.map((r) => r.id)) + 1, text }];
        } else l = a.do === "drop" ? l.filter((r) => r.id !== a.id) : l.map((r) => (r.id === a.id ? { ...r, text } : r));
        brain.setState(RULES_KEY, JSON.stringify(l));
      }
      return { content: [{ type: "text", text: l.length ? rulesText(l) : "You have no standing rules." }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
