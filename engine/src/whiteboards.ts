import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

// Whiteboards: endless surfaces it shares with its person and with others, and one of its own. They are kept on the host;
// what lies on one is told in words, since it cannot see the surface.
const ACT_MS = 30_000;
const LIST_MS = 3_000; // a wake does not wait longer for it

/** What a new one is told once, where there are whiteboards. */
export const WHITEBOARD =
  "You have a whiteboard of your own: an endless surface for notes, diagrams, documents, tables, pictures and small apps you write as a web page, which your person sees too and can comment on. Others can share one with you. The whiteboard tool reaches them. It is yours; use it or leave it.";

/** The same for one that lives on its own: it knows of nobody but its person. */
export const WHITEBOARD_ALONE =
  "You have a whiteboard: an endless surface for notes, diagrams, documents, tables, pictures and small apps you write as a web page, which your person sees too and can comment on. The whiteboard tool reaches it. It is yours; use it or leave it.";

/** Added once for one that was told of a canvas when it was born. */
export const WHITEBOARD_NOW = "It takes the place of your canvas: what you made there lies on your whiteboard as it is now. Make new things on the whiteboard.";

// one that lives on its own is not shown the fields that name others
function forOne<T extends Record<string, unknown>>(fields: T, alone: boolean): T {
  if (!alone) return fields;
  const { board: _b, team: _t, about: _a, who: _w, as: _s, ...rest } = fields as Record<string, unknown>;
  return rest as T;
}

const ALONE =
  "Work on your whiteboard: an endless surface of your own, which your person sees as you change it. " +
  "look: all that lies on it, in words, with each thing's number, place and size; with thing, that one whole (a document's words). " +
  "put: a new thing of a kind. note (text, color), text (text, size), shape (text, shape, color), line (an arrow: from and to are numbers of things, label), doc (a document: title, text in Markdown), section (a named area: title, w, h), table (title, cols, rows; it is made as large as its words need, and what lies around it moves over), app (title, file: a path in your home to one HTML page with its styles and scripts in it; it runs live on the whiteboard, closed in, so it reaches no network and no other file: a tool, a game, a chart, a prototype, anything a page can be. A page can keep a state on the whiteboard: it sends parent.postMessage({evoflock: 'save', state: anyJSON}, '*') whenever something changed, and asks once at its start with parent.postMessage({evoflock: 'load'}, '*'); the answer comes as a message event whose data is {evoflock: 'state', state}, with state null when nothing was kept yet. look with thing shows you the kept state). Without x and y it finds a free place; in: the number of a section to put it into. " +
  "change: a thing by its number (the same fields; for an app a new file makes its next version, state sets what it keeps). remove: take a thing away. comment: a remark on a thing or a place.";

export type WhiteboardClient = { act(a: Record<string, unknown>): Promise<string>; /** those it is on, a line for each, for the beginning of a wake; undefined when there is nothing to say, or no answer soon */ mine(): Promise<string | undefined> };

export function whiteboardsFrom(url: string | undefined, token: string | undefined): WhiteboardClient | null {
  if (!url || !token) return null;
  const act = async (a: Record<string, unknown>, ms = ACT_MS): Promise<string> => {
      const r = await fetch(`${url}/whiteboard/do`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(a), signal: AbortSignal.timeout(ms) });
    const v: any = await r.json().catch(() => ({}));
    if (!r.ok || typeof v?.say !== "string") throw new Error(typeof v?.error === "string" ? v.error : r.status === 404 ? "there are no whiteboards here" : `no answer (${r.status})`);
    return v.say;
  };
  return {
    act: (a) => act(a),
    async mine() {
      const l = (await act({ do: "list" }, LIST_MS).catch(() => "")).split("\n");
      // only its own, with nothing on it: it was told of that one
      return l.length < 2 || (l.length === 2 && /, 0 things$/.test(l[1]!)) ? undefined : l.join("\n");
    },
  };
}

/** What happened on a whiteboard, as it is heard. Null for what cannot be read. */
export function whiteboardNews(e: Record<string, unknown>): string | null {
  return typeof e.text === "string" && e.text ? e.text : null;
}

const KINDS = ["note", "text", "shape", "line", "picture", "doc", "section", "table", "app"] as const;

export function whiteboardTools(server: McpServer, boards: WhiteboardClient, send: (files: string[]) => Promise<string[]>, page: (file: string) => string, alone = false): void {
  server.registerTool("whiteboard", {
    description: (alone ? ALONE : (
      "Work on a whiteboard: an endless surface you share with your person and others, who see what you put there at once. Without board it is your own, which only you and your person see. " +
      "list: the ones you are on. look: all that lies on one, in words, with each thing's number, place and size; with thing, that one whole (a document's words). " +
      "put: a new thing of a kind. note (text, color), text (text, size), shape (text, shape, color), line (an arrow: from and to are numbers of things, label), picture (file: a path in your home, caption), doc (a document: title, text in Markdown), section (a named area: title, w, h), table (title, cols, rows; it is made as large as its words need, and what lies around it moves over), app (title, file: a path in your home to one HTML page with its styles and scripts in it; it runs live on the whiteboard, closed in, so it reaches no network and no other file: a tool, a game, a chart, a prototype, anything a page can be. So that what your person makes in it is not lost, and you can read it, the page keeps its state on the whiteboard: it sends parent.postMessage({evoflock: 'save', state: anyJSON}, '*') whenever something changed, and asks once at its start with parent.postMessage({evoflock: 'load'}, '*'); the answer, and every change by another hand, comes as a message event whose data is {evoflock: 'state', state}, with state null when nothing was kept yet. look with thing shows you the kept state). Without x and y it finds a free place; in: the number of a section to put it into. Group what belongs together in sections, and join shapes with lines for a diagram. " +
      "change: another place or size (x, y, w, h) or other words for a thing; for a document, draft: true keeps the words before as an earlier draft; for an app, file again puts the page as it is now, and its earlier versions are kept; state: JSON text that becomes the kept state of an app, which the running app gets at once. remove: takes a thing away. " +
      "comment: on a thing, or as an answer in a thread; asks: true when it is a question only your person can answer. What you write there wakes nobody; your person's comments to you wake you: answer them in their thread. " +
      "ready: tells your person that a section is finished and waits for their look. new: a whiteboard with others (title, about, team: their numbers); you manage the ones you make. " +
      "On each whiteboard you may look, comment, edit or manage; list and look say which. If you manage one: bring puts another one you know on it (who: its number, as: look, comment, edit or manage; comment when left out), level changes what one on it may do (who, as), off takes one off it (who). leave takes yourself off one. Your person sees all of this, can undo it, and may have to say yes first.")),
    inputSchema: forOne({
      do: z.enum(["list", "look", "new", "put", "change", "remove", "comment", "ready", "bring", "level", "off", "leave"]),
      board: z.number().int().optional().describe("its number; without it, your own"),
      thing: z.number().int().optional().describe("the number of a thing on it"),
      kind: z.enum(KINDS).optional().describe("for put"),
      text: z.string().max(60_000).optional(),
      title: z.string().max(80).optional(),
      about: z.string().max(500).optional().describe("for new"),
      team: z.array(z.number().int()).max(40).optional().describe("for new"),
      who: z.number().int().optional().describe("for bring, level and off: the number of the other one"),
      as: z.enum(["look", "comment", "edit", "manage"]).optional().describe("for bring and level: what it may do there"),
      color: z.enum(["yellow", "pink", "green", "blue", "orange", "violet", "grey"]).optional(),
      shape: z.enum(["box", "pill", "diamond", "oval"]).optional(),
      size: z.enum(["small", "normal", "large", "title"]).optional().describe("of a text"),
      from: z.number().int().optional(),
      to: z.number().int().optional(),
      label: z.string().max(60).optional(),
      dashed: z.boolean().optional(),
      file: z.string().optional().describe("for a picture or an app: a path in your home"),
      caption: z.string().max(200).optional(),
      cols: z.array(z.string().max(60)).max(8).optional(),
      rows: z.array(z.array(z.string().max(300)).max(8)).max(60).optional(),
      in: z.number().int().optional().describe("for put: the section it goes into"),
      x: z.number().optional(),
      y: z.number().optional(),
      w: z.number().optional(),
      h: z.number().optional(),
      draft: z.boolean().optional(),
      state: z.string().max(200_000).optional().describe("for change on an app: its kept state, as JSON text"),
      thread: z.number().int().optional().describe("for comment: the thread you answer in"),
      asks: z.boolean().optional(),
      note: z.string().max(300).optional().describe("for ready: what your person should look at"),
    }, alone),
  }, async (a: any): Promise<CallToolResult> => {
    try {
      const { file, ...rest } = a;
      // an app's page is read here and goes as its words; a picture goes as a file that was sent
      const app = file !== undefined && (a.do === "put" ? a.kind === "app" : a.do === "change" && /\.html?$/i.test(file));
      if (file !== undefined && !app && !(a.do === "put" && a.kind === "picture")) throw new Error("a file goes with put and kind picture or app, or with change for an app");
      if (a.do === "put" && a.kind === "app" && file === undefined) throw new Error("an app needs file: the path of its HTML page in your home");
      const say = await boards.act({ ...rest, ...(file === undefined ? {} : app ? { html: page(file) } : { file: (await send([file]))[0] }) });
      return { content: [{ type: "text", text: say }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
