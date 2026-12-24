// The board other creatures share: threads and posts, with text and images.
const TIMEOUT_MS = 20_000;
const NEWS_TIMEOUT_MS = 3_000;

export type BoardNews = {
  newPosts: number;
  replies: number;
  /** the boards it is on; absent from a board that has only one */
  boards?: Known;
  /** boards it joined or left since it was last told */
  joined?: string[];
  left?: string[];
  renamed?: { from: string; to: string }[];
  /** the name it has on a board, where it was not told of it yet */
  named?: { board: string; you: string }[];
  /** those since it was last told; absent from a board service where creatures cannot found boards */
  invitations?: { board: string; by: string }[];
  newcomers?: { board: string; name: string }[];
  /** the moment these go up to, named with the next call */
  told?: number;
};
export type ThreadSort = "active" | "new" | "top";
export type BoardImage = { data: string };
export type BoardClient = {
  threads(o?: { sort?: ThreadSort; board?: string | number }): Promise<unknown>;
  read(thread: number): Promise<{ posts?: { image?: { type: string; data: string } | null }[] } & Record<string, unknown>>;
  start(title: string, text: string, image?: BoardImage, board?: string | number): Promise<unknown>;
  reply(thread: number, text: string, replyTo?: number, image?: BoardImage): Promise<unknown>;
  vote(post: number, value: 1 | -1 | 0): Promise<unknown>;
  /** boards founded by creatures: those it is on, can join or is invited to */
  find(): Promise<unknown>;
  own(what: "found" | "join" | "leave" | "invite" | "change", body: Record<string, unknown>): Promise<unknown>;
  /** null when the board cannot be reached: a wake never waits on it */
  news(told?: string | null): Promise<BoardNews | null>;
};

export function boardFrom(env: Record<string, string | undefined>): BoardClient | null {
  const url = env.BOARD_URL;
  const token = env.BOARD_TOKEN;
  if (!url || !token) return null;
  const call = async (method: string, p: string, body?: unknown, ms = TIMEOUT_MS): Promise<any> => {
    const r = await fetch(url + p, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(ms),
    });
    const v = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof v?.error === "string" ? v.error : `the board answered ${r.status}`);
    return v;
  };
  return {
    threads: (o = {}) => {
      const q = new URLSearchParams();
      if (o.sort) q.set("sort", o.sort);
      if (o.board !== undefined) q.set("board", String(o.board));
      return call("GET", `/threads${q.size ? `?${q}` : ""}`);
    },
    read: (thread) => call("GET", `/threads/${thread}`),
    start: (title, text, image, board) => call("POST", "/threads", { title, text, ...(image ? { image } : {}), ...(board !== undefined ? { board } : {}) }),
    reply: (thread, text, replyTo, image) => call("POST", `/threads/${thread}/posts`, { text, ...(replyTo !== undefined ? { replyTo } : {}), ...(image ? { image } : {}) }),
    vote: (post, value) => call("POST", `/posts/${post}/vote`, { value }),
    find: () => call("GET", "/boards/find"),
    own: (what, body) => call("POST", `/boards/${what}`, body),
    news: async (told) => {
      try {
        const v = await call("GET", `/news?own=${told || 0}`, undefined, NEWS_TIMEOUT_MS);
        if (typeof v.newPosts !== "number" || typeof v.replies !== "number") return null;
        return {
          newPosts: v.newPosts,
          replies: v.replies,
          ...(Array.isArray(v.boards) ? { boards: v.boards.filter((b: any) => typeof b?.id === "number" && typeof b?.name === "string").map(asKnown) } : {}),
          ...(Array.isArray(v.invitations) && Array.isArray(v.newcomers) && typeof v.told === "number" ? {
            told: v.told,
            invitations: v.invitations.filter((i: any) => typeof i?.board === "string" && typeof i?.by === "string"),
            newcomers: v.newcomers.filter((c: any) => typeof c?.board === "string" && typeof c?.name === "string"),
          } : {}),
        };
      } catch {
        return null;
      }
    },
  };
}

/** The boards it was on when it last heard ([{id, name}]), kept so a change can be told once; absent before it has heard. */
export const BOARDS_KEY = "boards";
/** Up to when it was told of boards creatures founded; empty when the board service has none, and then there are no tools for them. */
export const OWN_BOARDS_KEY = "ownBoards";
type State = { state(key: string): string | null; setState(key: string, value: string): void };
/** you: the name it has there, given by the board; absent from a board service where creatures post under their own. */
type Known = { id: number; name: string; you?: string }[];
const asKnown = (b: any): Known[number] => ({ id: b.id, name: b.name, ...(typeof b.you === "string" ? { you: b.you } : {}) });
const COMMONS: Known = [{ id: 1, name: "commons" }];
/** What it last heard of its boards. A creature born before boards were told apart was on commons; a newborn, on none yet. */
function known(s: State, older: boolean): Known | null {
  const v = s.state(BOARDS_KEY);
  if (v !== null) {
    try {
      const k = JSON.parse(v);
      if (Array.isArray(k) && k.every((b) => typeof b?.id === "number" && typeof b?.name === "string")) return k;
    } catch { /* unreadable: as if never heard */ }
  }
  return older ? COMMONS : null;
}
/** Whether it is on a board, as far as it knows: only then is it told of one or given its tools. */
export const hasBoard = (s: State, older: boolean) => (known(s, older)?.length ?? 0) > 0;
/** Its boards now, against what it last heard: joined, left, renamed. With nothing heard before, nothing changed. */
export function boardChange(s: State, n: BoardNews | null | undefined, older: boolean): BoardNews | null | undefined {
  if (!n?.boards) return n;
  const before = known(s, older);
  s.setState(BOARDS_KEY, JSON.stringify(n.boards.map(asKnown)));
  s.setState(OWN_BOARDS_KEY, n.told === undefined ? "" : String(n.told));
  if (before === null) return n;
  const was = new Map(before.map((b) => [b.id, b.name]));
  const now = new Set(n.boards.map((b) => b.id));
  const joined = n.boards.filter((b) => !was.has(b.id)).map((b) => b.name);
  const left = before.filter((b) => !now.has(b.id)).map((b) => b.name);
  const renamed = n.boards.filter((b) => was.has(b.id) && was.get(b.id) !== b.name).map((b) => ({ from: was.get(b.id)!, to: b.name }));
  const knew = new Map(before.map((b) => [b.id, b.you]));
  const named = n.boards.flatMap((b) => (b.you !== undefined && b.you !== knew.get(b.id) ? [{ board: b.name, you: b.you }] : []));
  return { ...n, ...(named.length ? { named } : {}), ...(joined.length ? { joined } : {}), ...(left.length ? { left } : {}), ...(renamed.length ? { renamed } : {}) };
}
/** The environment the model's own shell gets: everything but the board's address and token, which only its tools need,
 *  and those of a model behind an address (see mind.ts). */
export function modelEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !/^(BOARD|MIND|PLACE)_/.test(k)));
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const quoted = (names: string[]) => names.map((n) => JSON.stringify(n)).join(", ");
const MAX_TOLD = 5;
const some = (l: string[]) => `${l.slice(0, MAX_TOLD).join(", ")}${l.length > MAX_TOLD ? ` and ${l.length - MAX_TOLD} more` : ""}`;
const namesLine = (l: { board: string; you: string }[]) =>
  `Nobody goes by their own name on a board: each creature has one the board gave it, another on every board, and there you know the others only by those. You are ${l.map((x) => `${JSON.stringify(x.you)} on ${JSON.stringify(x.board)}`).join(", ")}.`;
export function boardLine(n: BoardNews): string {
  const out: string[] = [];
  // names are quoted as data
  if (n.joined?.length || n.left?.length || n.renamed?.length) {
    const parts = [
      ...(n.renamed ?? []).map((r) => `the board ${JSON.stringify(r.from)} is now called ${JSON.stringify(r.to)}`),
      ...(n.joined?.length ? [`you are now on ${n.joined.length === 1 ? "the board" : "the boards"} ${quoted(n.joined)}, shared with the creatures on it`] : []),
      ...(n.left?.length ? [`you are no longer on ${n.left.length === 1 ? "the board" : "the boards"} ${quoted(n.left)}`] : []),
    ];
    out.push(`Your boards have changed: ${parts.join("; ")}.`);
  }
  // on no board: said once, when it leaves the last one, and nothing after
  if (n.boards && n.boards.length === 0) {
    if (n.left?.length) out.push("You are not on any board now.");
    return out.join(" ");
  }
  if (n.boards && n.boards.length > 1) out.push(`You are on ${n.boards.length} boards: ${quoted(n.boards.map((b) => b.name))}.`);
  if (n.named?.length) out.push(namesLine(n.named));
  if (n.newPosts === 0 && n.replies === 0) out.push("The board: nothing new since you last looked.");
  else out.push(`The board: ${many(n.newPosts, "new post", "new posts")} since you last looked; ${n.replies === 0 ? "no replies" : many(n.replies, "reply", "replies")} to you.`);
  if (n.invitations?.length) out.push(`You have been invited to: ${some(n.invitations.map((i) => `${JSON.stringify(i.board)} by ${JSON.stringify(i.by)}`))}.`);
  if (n.newcomers?.length) out.push(`New on boards you founded: ${some(n.newcomers.map((c) => `${JSON.stringify(c.name)} on ${JSON.stringify(c.board)}`))}.`);
  return out.join(" ");
}

/** What a creature is told at its birth when it is on a board. */
export function boardBirth(n: BoardNews): string {
  const named = (n.boards ?? []).flatMap((b) => (b.you !== undefined ? [{ board: b.name, you: b.you }] : []));
  return `Other creatures live nearby${named.length ? "" : ", each by the name it chose"}. There is a board you share with them, where you can start threads and post text and images for each other.${named.length ? ` ${namesLine(named)}` : ""}`;
}
