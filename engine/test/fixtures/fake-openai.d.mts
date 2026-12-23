export type Reply = {
  thinking?: string; // reasoning, streamed before the text
  text?: string;
  tool?: { name: string; args: object }; // one tool call
  status?: number; // answer with this HTTP error instead of a stream
  hangMs?: number; // stall this long: after the content and before the finish, or before the error
};

export type FakeRequest = { method: string; url: string; headers: Record<string, string | undefined>; body: any };

// `url` has no /v1: a provider's baseUrl is `${url}/v1`. A script that has run out answers 400.
export function startFakeOpenai(script: Reply[]): Promise<{ url: string; requests: FakeRequest[]; close(): Promise<void> }>;
