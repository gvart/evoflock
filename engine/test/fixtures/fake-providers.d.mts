export type Kind = "chat" | "responses" | "gemini" | "messages";
// The bill is worked out here on its own, so that it can check somebody else's.
export type Rate = { input: number; cached: number; write: number; output: number }; // dollars per million tokens
export type Price = Rate & { call?: number; over?: Rate & { above: number } }; // call: dollars per call; over: all of a prompt longer than that
export type Used = { prompt: number; cached: number; write: number; output: number }; // prompt includes cached and write
export type Reply = {
  thinking?: string; // comes before the text, with an encrypted part or a signature where the format has one
  text?: string;
  tool?: { name: string; args: object }; // one tool call
  usage?: object | null; // in the format's own words, instead of a fixed one; null leaves it out. A `cost` in it is the bill for chat
  status?: number; // answer with this HTTP error instead of a stream
  body?: object; // the body of that error, or of an answer that does not stream
  headers?: object; // more headers of the answer
  cutAfter?: number; // break the connection after this many events, at the latest before the last one; a ping counts, a comment line does not. An answer in one piece breaks in its middle
  // how a 200 ends, otherwise well. cap: the longest answer allowed was reached. error: an error as the last event,
  // without final usage. failed: response.failed, which only responses has
  end?: "cap" | "error" | "failed";
  bill?: Used; // what this call costs, whatever it tells; also makes an HTTP error cost something
  hold?: Promise<unknown>; // stall there until this is settled, for a stream
  hangMs?: number; // stall this long: after the content and before the last events, or before an error
};
export type FakeRequest = { method: string; path: string; headers: Record<string, string | undefined>; body: any; bytes: number };

export function signature(n: number): string; // the encrypted part of the thought in the nth answer

// `url` is the bare address: add /v1, or /v1beta for gemini. Every request is kept, also one to an address it
// does not have, which gets 404 and takes no reply. A script that has run out answers 400.
export function startFakeProvider(kind: Kind, script: (Reply | ((request: FakeRequest) => Reply))[], price?: Price): Promise<{
  url: string;
  requests: FakeRequest[];
  billed(): number; // dollars for all calls so far, each counted when its answer begins; throws without a price
  noDate(): void; // from now on no answer has a Date, unless the script gives one
  counts(of: (request: FakeRequest) => number): void; // messages: from now on it says how many tokens a call would have; before, that address is not there
  dates(now: () => number): void; // from now on each answer has the time of this clock as its Date
  close(): Promise<void>;
}>;
