export type Kind = "chat" | "responses" | "gemini" | "messages";
export type Reply = {
  thinking?: string; // comes before the text, with an encrypted part or a signature where the format has one
  text?: string;
  tool?: { name: string; args: object }; // one tool call
  usage?: object | null; // in the format's own words, instead of a fixed one; null leaves it out
  status?: number; // answer with this HTTP error instead of a stream
  body?: object; // the body of that error, or of an answer that does not stream
  headers?: object; // more headers of the answer
  cutAfter?: number; // break the connection after this many events; a ping counts, a comment line does not
  hangMs?: number; // stall this long: after the content and before the last events, or before an error
};
export type FakeRequest = { method: string; path: string; headers: Record<string, string | undefined>; body: any; bytes: number };

export function signature(n: number): string; // the encrypted part of the thought in the nth answer

// `url` is the bare address: add /v1, or /v1beta for gemini. Every request is kept, also one to an address it
// does not have, which gets 404 and takes no reply. A script that has run out answers 400.
export function startFakeProvider(kind: Kind, script: (Reply | ((request: FakeRequest) => Reply))[]): Promise<{ url: string; requests: FakeRequest[]; close(): Promise<void> }>;
