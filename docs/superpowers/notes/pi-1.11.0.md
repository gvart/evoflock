# What pi 1.11.0 does, measured

Run on a Mac on 2026-12-23 with our real `selftools.ts`, through a recording relay, against Ollama (`qwen3:1.7b`) and OpenRouter (`openai/gpt-5-nano`, `openai/gpt-6-luna`). Total cost under one cent.

Flags used:
`pi --mode json --agent-dir <dir> --no-session --offline -nc -ns -np -na -ne -e builtin:mcp -e <extension> --model mind/<id> --system-prompt <text>`, prompt on stdin. A sleep adds `--no-tools --no-mcp`.

`models.json`: provider `mind` with `baseUrl`, `api: "openai-completions"`, `apiKey: "$MIND_TOKEN"`, `models: [{ id, contextWindow }]`.
`mcp.json`: `{ "autoEnableCodemode": false, "mcpServers": { "self": { command, args, env, "exposure": "direct" } } }`.

| Question | Answer |
|---|---|
| Is our system prompt the only one? | Almost. Pi adds `<model>You are powered by the model ID (provider: mind).</model>` and `<cwd>`. True, and harmless |
| Are our tools declared directly? | Yes, as `mcp__self__remember` and so on, next to read, bash, edit, write |
| Does a sleep declare tools? | No |
| Does an added text after a tool call reach the model? | Yes, through the `tool_result` event |
| Is `AGENTS.md` in the working folder read? | No |
| Does the stream carry token usage? | Yes, per model call, with cache reads and writes. Its `cost` is 0 for a model without prices |
| Is the creature's token all it sends? | Yes, as the bearer token |
| Retries | 401, 402 and 403: none. 429 and a refused connection: 3, after 2, 4 and 8 seconds |
| Exit code after a model error | 0. The error is only in the last assistant message: `stopReason: "error"`, `errorMessage` starting with the status, such as `402: {…}` |
| Input shapes | bash `{command}`, write `{path, content}`, edit `{path, edits: [{oldText, newText}]}`. An edit can hold several changes |
| A tool call with wrong input | `tool_execution_end` whose result text starts `Validation failed`; the model can try again |

Decisions from this:
- The relay answers 402 when money is used up, so Pi stops at once.
- 402 maps to the end reason `limit`, together with 429.
- The end reason comes from the last assistant message, never from the exit code.

## Fixtures

`engine/test/fixtures/pi/*.jsonl` is the real stdout of Pi 1.11.0 against `engine/test/fixtures/fake-openai.mjs`, with the flags above (no extra extension, our `selftools.ts` over MCP). The working folder reads `/home/creature`. Token counts and error texts are the fake's.

- `usage.input` leaves out cached tokens: 1200 prompt tokens with 800 read from and 100 written to the cache give `input: 300`. `message_update` lines carry zero usage; read it from `message_end`.
- Retries show as `auto_retry_start` and `auto_retry_end`. A run with 3 retries has 4 `agent_start` and 4 `agent_end` lines; `agent_settled` comes once, last.
- `aborted.jsonl` (SIGTERM mid-answer) just stops after a `message_update`: no assistant `message_end`, no `agent_end`, no `agent_settled`. Exit code 143.

## Stopping during `bash`

Measured on a Mac. Not measured on Linux.

| Signal to Pi | Command running | Left alive |
|---|---|---|
| SIGTERM to its pid or its process group | `sleep 40`, also with `sleep 41 &` in the same call, or with TERM and HUP trapped | Nothing. The MCP server goes too. Exit 143 after 0.3 to 2 seconds |
| SIGKILL to its pid or its process group | `sleep 40` | The command. Each `bash` call is its own process group, so Pi's group does not hold it |
| SIGSTOP Pi, SIGKILL each descendant's group, SIGKILL Pi | `sleep 47` | Nothing |
| SIGTERM | a background process from an earlier, finished call (`sleep 43 >/dev/null 2>&1 &`) | It stays, its parent now pid 1 |
| SIGTERM | a process that made its own session and lost its parent (double fork and `setsid`) | It stays, its parent now pid 1 |

A normal end leaves background processes too, in the same way. Stopped during a command, stdout ends on `tool_execution_update`: there is no `tool_execution_end`.

So, to stop a wake: SIGTERM Pi and give it a few seconds. If it has not exited, do the third row instead of a plain SIGKILL. Neither catches what a finished call left behind: it is no longer under Pi. Marking the environment and searching for the mark is not enough on a Mac (`ps -E` showed it for a background `node` and not for `sleep`). On Linux, `/proc/<pid>/environ` or the service's cgroup should find them; not measured. `creature.service` sets no `KillMode`, so by systemd's default stopping the service should end them (read from the unit file, not measured).

## OpenAI and Gemini, built in

Fake servers and dummy keys, with a proxy that refused everything else.

| | OpenAI | Gemini |
|---|---|---|
| Provider, model used | `openai`, `gpt-5.4-nano` | `google`, `gemini-2.5-flash` |
| Format | `openai-responses` | `google-generative-ai` |
| Request | `POST {baseUrl}/responses` | `POST {baseUrl}/models/<id>:streamGenerateContent?alt=sse` |
| Default `baseUrl` | `https://api.openai.com/v1` | `https://generativelanguage.googleapis.com/v1beta` |
| Key sent as | `authorization: Bearer` | `x-goog-api-key` |

Both accept `{"providers":{"<name>":{"baseUrl":"…","apiKey":"$MIND_TOKEN"}}}` in `models.json`, and then nothing went anywhere else. Without `apiKey` the provider's own variable is used (`OPENAI_API_KEY`, `GEMINI_API_KEY`). A model id the built-in list lacks is not found: `--model openai/gpt-5-nano` exits 1 as ambiguous with OpenRouter's ids.

## Claude Code with an API key and `ANTHROPIC_BASE_URL`

Claude Code 2.1.356 on a Mac, the flags of `adapter/claude.ts` (without its MCP config and settings), dummy key, empty `HOME` and `CLAUDE_CONFIG_DIR`, a proxy that refused everything else.

- Model calls all went to `ANTHROPIC_BASE_URL` as `POST /v1/messages?beta=true`, key in `x-api-key`: the turns of a wake, the separate call `WebSearch` makes, and a sleep.
- Not everything goes there. It also opens connections straight to `api.anthropic.com` (its debug log names event logging and a bootstrap fetch). The key in them, if any, was not seen.
- `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` stopped those.
- `WebFetch` still asks `api.anthropic.com` directly whether a domain is safe, and fails when it cannot ("Unable to verify if domain … is safe to fetch"). Its own model call was therefore not observed.
