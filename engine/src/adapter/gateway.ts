import { contextWindow, relayEnv } from "../mind.ts";
import type { Mind } from "../mind.ts";

const MIN_WINDOW = 100_000; // it takes a smaller one for this one
const MAX_TOKENS = 16_000; // the longest answer: what a call with a limit in money may have

/** The environment in which Claude Code thinks with a model at MIND_URL. `home` is a folder of its own for it: a login the
 *  creature has is neither used nor changed. */
export function gatewayEnv(env: NodeJS.ProcessEnv, url: string, token: string, mind: Mind, home: string): NodeJS.ProcessEnv {
  // whatever it starts itself, and by whatever name, thinks with the same model
  const same = Object.fromEntries(["HAIKU", "SONNET", "OPUS", "FABLE"].map((k) => [`ANTHROPIC_DEFAULT_${k}_MODEL`, mind.model]));
  return {
    ...relayEnv(env),
    ...same,
    ANTHROPIC_BASE_URL: url.replace(/\/v1\/?$/, ""), // it adds /v1 itself
    ANTHROPIC_AUTH_TOKEN: token,
    CLAUDE_CONFIG_DIR: home,
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(Math.max(MIN_WINDOW, contextWindow(mind))),
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(MAX_TOKENS),
    FORCE_PROMPT_CACHING_5M: "1", // one that is kept for longer costs more
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  };
}
