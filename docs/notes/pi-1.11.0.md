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

## Paid formats

Measured on a Mac on 2026-12-23 with Pi 1.11.0 and Claude Code 2.1.357, through our real `pi.ts` and `claude.ts` with `selftools.ts`, against `engine/test/fixtures/fake-providers.mjs`. Dummy keys, empty `HOME` and `CLAUDE_CONFIG_DIR`, and a proxy that refused every address and wrote down what was asked for. No provider was called. So this shows what the two programs send and accept, **not** what a provider accepts.

The fake's streams follow `providers-2026-12.md`, the public documentation of each format and what Pi's source reads. They were not recorded from a provider.

### Pi: OpenAI (`openai-responses`) and Gemini (`google-generative-ai`)

Provider `mind` in `models.json`; model ids `made-up-1`, `gpt-6.2-sol`, `gemini-3.8-flash`, `gemini-4-neon`.

| | OpenAI | Gemini |
|---|---|---|
| Request | `POST {baseUrl}/responses` | `POST {baseUrl}/models/<id>:streamGenerateContent?alt=sse` |
| `$MIND_TOKEN` sent as | `authorization: Bearer` | `x-goog-api-key` |
| Fields, entry as `pi.ts` writes it today | `model, input, tools, stream, prompt_cache_key, store: false, max_output_tokens: 16384` | `contents, systemInstruction, tools, generationConfig.maxOutputTokens: 16384` |
| More with `reasoning: true` | `reasoning: {effort: "medium", summary: "auto"}`, `include: ["reasoning.encrypted_content"]` | `generationConfig.thinkingConfig: {includeThoughts: true, thinkingLevel: "MEDIUM"}`; for a made-up id `thinkingBudget: -1` |
| With `maxTokens: 16000` | `max_output_tokens: 16000`, less near the end of the window, see below | `maxOutputTokens: 16000`, less in the same way |
| System prompt | first item of `input`, `{role, content: "text"}` without a `type`; role `developer` with `reasoning: true`, else `system`. `instructions` is not used | `systemInstruction` |
| Tools | `type: "function"`, no `strict` | `functionDeclarations` with `parametersJsonSchema`. For ids of Gemini 3 and 4 also `toolConfig.functionCallingConfig.mode: "VALIDATED"` |
| Wake of three calls with two tools | works | works |
| Comes back unchanged | reasoning item, message and function call, deep-equal to what was sent, ids too. The encrypted part exists only when `include` asked for it, so only with `reasoning: true` | `thoughtSignature` on its call, and the thought. Call ids come back only for Gemini 3 and 4 ids |
| Next call | begins with all of the last one; the rest of the body is the same | the same |
| An image from `read` | left out, with a sentence, unless the model has `input: ["text", "image"]`. With it: an `input_image` **inside** `function_call_output.output`, which is then a list | left out in the same way. With it, for ids of Gemini 3 and 4: `inlineData` **inside** `functionResponse.parts`. For `gemini-2.5-flash`: a user turn of its own after the result, with a text and `inlineData` |
| 403 | one try, `mind API error (403): …`, end `error`, not `auth` | one try, the body as text, end `error`, not `auth` |
| 402 | one try | one try |
| 429, 503, a stream that breaks off | 4 tries in about 14 seconds | the same |
| No usage in the stream | the wake goes on | the same |
| `errorMessage` for 402 | `mind API error (402): {"message":…}` | the body as text: `{"error":{"code":402,"message":…}}`. The status shows only if the body has it |
| End reason in `pi.ts` for 402 and 429 | **`error`**, not `limit` | **`error`**, not `limit` |

On chat the message starts with `402:` and the reason is `limit`, as before. `pi.ts` looks only at the start of the text.

The call that shortens the memory has no tools and no `prompt_cache_key`, a system prompt of Pi's own, and the full cap. The call after it starts anew: it does not begin with the messages of the one before.

**The cap falls as the memory fills.** Pi asks for no more than the window minus its own estimate of the input minus 4,096. With a window of 32,000 and `maxTokens: 16000` the calls with about 53 KB asked for 13,048 to 13,185; with today's 16,384 the longest calls before shortening went down to 9,080 in English and 8,020 in Ukrainian. By its source it can go down to 1. So a call can ask for less than 16,000, and also for less than 2,000.

**How an answer with status 200 can end** (the fake's `end`; its error text is "the answer broke off")

| Ending | Chat | OpenAI | Gemini |
|---|---|---|---|
| Cap reached | `done`, 1 call | `response.incomplete`: `done`, 1 call | `MAX_TOKENS`: `done`, 1 call |
| An error inside the stream | `error`, 1 call | event `error`: `error`, 1 call | code 503: `error`, 4 calls |
| `response.failed` with `server_error` | | `error`, 4 calls | |

Whether Pi asks again seems to depend on the words of the error, so another text can give another number.

### Claude Code

Flags and hook of `adapter/claude.ts`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`. The token arrives as `authorization: Bearer`. The only address used was `POST /v1/messages?beta=true`; `count_tokens` was never asked.

**Models asked for**

| | No variable | `ANTHROPIC_DEFAULT_HAIKU_MODEL` = the model | That and the same for `OPUS`, `SONNET`, `FABLE` |
|---|---|---|---|
| Wake, sleep, `WebSearch`, `WebFetch`, a helper without a named model, `Explore` | the wake's own | the wake's own | the wake's own |
| A helper started with `model: "haiku"` | `claude-haiku-5-5` | the wake's own | the wake's own |
| … another name (`"sonnet"`, `"opus"`, `"fable"`) | `claude-sonnet-5-6`, `claude-opus-5-6`, `claude-fable-5-2` | **still those** | the wake's own |

`CLAUDE_CODE_SUBAGENT_MODEL` did not change the last row. Checked with wakes on Sonnet 5.6, Opus 5.6 and, for the last column, Haiku 5.5. The `WebFetch` page was on 127.0.0.1 with a certificate of our own and `skipWebFetchPreflight: true`. Without that setting it asked `api.anthropic.com` first and gave up.

| Question | Answer |
|---|---|
| `max_tokens` | 128,000 on every call; 16,000 on every call with `CLAUDE_CODE_MAX_OUTPUT_TOKENS=16000`. An answer cut by the cap is asked for again with the same cap: 4 calls, then `error` |
| Cache lifetime | `{"type":"ephemeral"}` with no `ttl`, with and without `FORCE_PROMPT_CACHING_5M=1`. Three marks in calls of the wake and of a helper, none in those of `WebSearch` and `WebFetch` |
| Tools with a `type` | only `web_search_20250305`, in the call `WebSearch` makes. `permissions: {deny: ["WebSearch"]}` in the settings removes the tool |
| `speed`, `service_tier`, `inference_geo` | never sent |
| Fields | `model, messages, system, tools, metadata, max_tokens, thinking, context_management, output_config, stream`; the search call also `tool_choice` |
| Not in the plain format | messages with role `system`, some with an `output_config` of their own; `tool_reference` blocks; `defer_loading` on tools |
| Tools | our memory tools are **not** in the first call. The model loads them with `ToolSearch`, and `tools` grows from 12 to 16 or more |
| Thinking | comes back with its signature unchanged |

**When we refuse** (body in Claude's form, with the sentence about money)

| Answer | Tries | End in `claude.ts` |
|---|---|---|
| 402, with or without `x-should-retry: false` | 1 | `error` |
| 429 with `x-should-retry: false` | 1 | **`limit`**, with our sentence |
| 429 without it, 503, 529 | announces 10 retries; 9 tries in the first 2 minutes, then we stopped it | not measured |
| 403 | 1 | `auth` |
| 400 | 4, for other calls than the main one too. The 2nd is the same as the 1st. The 3rd leaves out `context_management`. The 4th also leaves out the `system` messages and writes out all tools: the main call went from 12 tools and 45 KB to 36 and 81 KB, a helper's from 8 and 30 KB to 29 and 60 KB | `error` |
| An error inside a 200 stream (`overloaded_error`) | 7 tries in the first minute, then we stopped it | not measured |

402, 403 and 429 with the header end a wake the same way in the middle of it. **A refused side call does not end the wake**: with 400, 403 or 429 on the helper, the search and the page reader, each came back as a failed tool or notice, the next tool ran, and the wake ended `done`. There, too, 403 and 429 with `x-should-retry: false` took one try.

**When it shortens its memory.** By the usage the fake reported, on `claude-sonnet-5-6`:

| `CLAUDE_CODE_AUTO_COMPACT_WINDOW` | Shortens after an answer that reports |
|---|---|
| not set | 400,000 tokens (not yet at 350,000) |
| 200,000 | 180,000 (not at 160,000) |
| 100,000 | 80,000 (not at 70,000) |
| 64,000 | the same as 100,000 |

The variable is named in the program, not in documentation we read; no value between 64,000 and 100,000 was tried. Shortening is one call with the whole conversation, all tools and the usual cap. Answered with a tool call instead of text, it is made a second time.

### Sizes

The real engine with a brain filled by hand: the text it wakes with was 10,200 to 11,900 characters, near its limit of 12,000. Then ten tool results of 6,000 bytes. Tokens are what Ollama counts for `qwen3:1.7b`; for Claude's own calls its text was put into the chat format first, so those are only a hint. **No tokens of OpenAI, Google or Anthropic were measured here.**

| Call | Pi, bytes | Tokens | Bytes per token | Claude Code, bytes | Tokens, hint |
|---|---|---|---|---|---|
| First, new creature | 13,471 | 2,797 | 4.8 | 46,418 | 10,238 |
| First, English | 23,033 | 4,922 | 4.7 | 55,976 | 12,362 |
| First, German | 23,899 | 5,718 | 4.2 | 56,842 | 13,158 |
| First, Ukrainian | 29,154 | 7,112 | 4.1 | 62,098 | 14,552 |
| First, Ukrainian, with a board | 32,168 | 7,687 | 4.2 | 62,265 | |
| Twelfth, English | 89,455 | 18,775 | 4.8 | 130,664 | |
| Twelfth, German | 91,008 | 22,761 | 4.0 | 132,180 | |
| Twelfth, Ukrainian | 98,387 | 23,485 | 4.2 | 139,406 | |
| Shortens the memory (Pi: window 32,000), English | 23,553 | 5,242 | 4.5 | 102,809 (after seven calls) | |
| … German | 24,602 | 6,618 | 3.7 | not measured | |
| … Ukrainian | 26,307 | 6,942 | 3.8 | not measured | |
| The call after it, English | 45,657 | 9,448 | 4.8 | 58,922 | |
| … German | 46,063 | 11,091 | 4.2 | | |
| … Ukrainian | 67,978 | 15,689 | 4.3 | | |

Part 1's recordings on OpenRouter, written out again as JSON: 10,408 bytes were 1,801 tokens on `gpt-5-nano` and `gpt-6-luna`, 5.8 bytes per token. Once an encrypted thought was in the messages it was 8.4 to 8.6 on `gpt-5-nano`.

**For `sizes()`:** 6 bytes per token instead of 4, and 80,000 for the first call as planned. 6 covers plain text; encrypted thoughts were above it, and 9 would cover all that was measured. The largest first call measured is 62,265 bytes; the same with 12,000 Cyrillic letters would be about 68,500, and 2,000 are added. Pi alone would need about 41,000. A text wholly in a script of three bytes a letter, such as Chinese, would come to about 82,500 with Claude Code (arithmetic).

### Fixtures

`engine/test/fixtures/paid/`: `*-wake.jsonl`, `*-sleep.jsonl` and `claude-after-400.jsonl` (the four tries of a helper's call) are requests, one a line, with a few headers. In Claude Code's, `tools` is a list of names; `claude-tools.jsonl` has each once with its type and `defer_loading` as in the wake (after a 400 the 4th try has no `defer_loading`). `claude-helpers.jsonl`: model and cap of each call of a wake on Opus with only the Haiku variable set, and helpers started as `haiku`, `sonnet`, `opus` and `fable`. `pictures.jsonl`: the messages around a picture, for each format, Gemini twice; for Claude also a PDF, which is a `document` part inside the tool result. `*.out.jsonl` is what the program printed, without the lines that say nothing about the end. Texts over 160 characters are cut and end in `…`, so **sizes come from the tables above, never from these files**. Folders, ids, the system's name and ports are replaced, and in the programs' own texts these words: monitor is await, watch is follow, owner is holder, and others of that kind. So Claude Code's tool `Monitor` is called `Await` in `claude-after-400.jsonl`.

### Not measured

- Whether any provider accepts these requests, or its real streams look like the fake's.
- Billed tokens of OpenAI, Google and Anthropic, and whether `count_tokens` takes the fields listed as not plain.
- Several tool calls in one answer; a signature on a text part that comes back.
- Claude Code past its retries for 429, 503 and 529; what it does when shortening is refused and the memory is really full.
- `WebFetch`'s safety question answered by the real address, and whether it carries the token.
- Claude Code with the settings it fetches at the start: that address was refused in every run. Anything on Linux.
