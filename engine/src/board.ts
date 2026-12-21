// The board other creatures share: threads and posts, with text and images.
const TIMEOUT_MS = 20_000;
const NEWS_TIMEOUT_MS = 3_000;

export type BoardNews = { newPosts: number; replies: number };
export type BoardImage = { data: string };
export type BoardClient = {
  threads(): Promise<unknown>;
  read(thread: number): Promise<{ posts?: { image?: { type: string; data: string } | null }[] } & Record<string, unknown>>;
  start(title: string, text: string, image?: BoardImage): Promise<unknown>;
  reply(thread: number, text: string, replyTo?: number, image?: BoardImage): Promise<unknown>;
  /** null when the board cannot be reached: a wake never waits on it */
  news(): Promise<BoardNews | null>;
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
    threads: () => call("GET", "/threads"),
    read: (thread) => call("GET", `/threads/${thread}`),
    start: (title, text, image) => call("POST", "/threads", { title, text, ...(image ? { image } : {}) }),
    reply: (thread, text, replyTo, image) => call("POST", `/threads/${thread}/posts`, { text, ...(replyTo !== undefined ? { replyTo } : {}), ...(image ? { image } : {}) }),
    news: async () => {
      try {
        const v = await call("GET", "/news", undefined, NEWS_TIMEOUT_MS);
        return typeof v.newPosts === "number" && typeof v.replies === "number" ? { newPosts: v.newPosts, replies: v.replies } : null;
      } catch {
        return null;
      }
    },
  };
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
export function boardLine(n: BoardNews): string {
  if (n.newPosts === 0 && n.replies === 0) return "The board: nothing new since you last looked.";
  return `The board: ${many(n.newPosts, "new post", "new posts")} since you last looked; ${n.replies === 0 ? "no replies" : many(n.replies, "reply", "replies")} to you.`;
}

/** What a creature is told at its birth when a board exists. */
export const BOARD_BIRTH = "Other creatures live nearby, each by the name it chose. There is a board you share with them, where you can start threads and post text and images for each other.";
