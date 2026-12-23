# What the paid providers say, December 2026

Everything here was read on 2026-12-23 from public pages, except where a line says "source" or "measured". No key was used and no paid call was made. Prices are US dollars per million tokens. They change: read the page again before relying on one.

Short names used in the plan: **chat** = `POST /chat/completions`, **responses** = `POST /responses`, **gemini** = `POST /models/<id>:streamGenerateContent`, **messages** = Claude's `POST /v1/messages`.

## What decides the plan

| | OpenAI | Gemini | OpenRouter | Claude |
|---|---|---|---|---|
| Base address | `https://api.openai.com/v1` | `https://generativelanguage.googleapis.com/v1beta` | `https://openrouter.ai/api/v1` | `https://api.anthropic.com` |
| Format a creature needs | responses | gemini (chat exists, in beta) | chat | messages |
| Usage while streaming | yes, at the end | yes | yes, with the cost in dollars | yes |
| Model list says context size | no | yes | yes | yes |
| Model list says price | no | no | yes | no |
| No credit | 429 | 402 | 402 | 402 |
| Cap on output covers thinking | yes | yes | "on most providers" | yes |
| Free way to count a prompt first | not said whether free | not checked | none found | yes, an estimate |

## OpenAI

**Format.** Chat completions "remains supported", but "Starting with GPT-5.4, Chat Completions does not support tool calling with `reasoning_effort` values other than `none`", and "GPT-6 Astra and GPT-6.1 Sol require the Responses API for tool calling" ([migrate to responses](https://developers.openai.com/api/docs/guides/migrate-to-responses)). GPT-6.1 Terra: "Tool calling requires the Responses API" ([model page](https://developers.openai.com/api/docs/models/gpt-6.1-terra)). A creature cannot live without tools, so OpenAI needs responses.

**Model list.** `GET /v1/models` gives `id`, `created`, `object`, `owned_by`, `shutdown_date`. No context size, no price ([reference](https://developers.openai.com/api/reference/resources/models/methods/list)).

**Prices** ([pricing](https://developers.openai.com/api/docs/pricing)), HTML only; no machine-readable list was found.

| Model | Input | Cached | Cache write (30 min) | Output |
|---|---|---|---|---|
| gpt-6.3-astra, gpt-6.2-astra | 8 | 0.40 | 10 | 40 |
| gpt-6-astra | 10 | 1 | 12.50 | 50 |
| gpt-6.2-sol, gpt-6.1-sol | 2 | 0.10 | 2.50 | 10 |
| gpt-6-sol | 2 | 0.20 | 2.50 | 10 |
| gpt-6.1-terra | 1 | 0.05 | 1.25 | 5 |
| gpt-6-luna | 0.10 | 0.01 | 0.125 | 0.50 |

- Above 272,000 input tokens the whole request costs twice as much for input and 1.5 times for output.
- A 12-hour cache write costs 2.5 times input instead of 1.25.
- Fast costs twice; Flex and Batch about half. Regional processing adds 10%. Web search costs $10 per 1,000 calls.
- The tier used can differ from the tier asked for.

**Usage.** On chat, `stream_options.include_usage` adds a last chunk with empty `choices`; if the stream is interrupted "you may not receive the final usage chunk" ([reference](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)). Details: `cached_tokens` for reads and `cache_write_tokens` for writes ([caching](https://developers.openai.com/api/docs/guides/prompt-caching)). Reasoning is billed as output and is inside the output count ([reasoning](https://developers.openai.com/api/docs/guides/reasoning)). On responses the end events are `response.completed`, `response.incomplete` and `response.failed` ([streaming](https://developers.openai.com/api/docs/guides/streaming-responses)). That `response.completed` and `response.incomplete` carry `response.usage` comes from Pi's source and OpenRouter's docs, not from a page of OpenAI that we could read.

**Cap on output.** `max_output_tokens` on responses, `max_completion_tokens` on chat; both include reasoning. `max_tokens` is deprecated and some models refuse it. Pi's source says responses refuses a cap below 16.

**Counting first.** `POST /v1/responses/input_tokens` "returns the exact count the model will receive" ([token counting](https://developers.openai.com/api/docs/guides/token-counting)). The page does not say whether it is free.

**Images** cost up to 3,000 tokens each at high detail and up to 36,000 at original detail on gpt-6-astra ([images](https://developers.openai.com/api/docs/guides/images-vision)).

**Errors** ([error codes](https://developers.openai.com/api/docs/guides/error-codes)): 401 bad key, 403 region, 429 for a rate limit and also for no credit (`credit_balance_exhausted`, `organization_usage_limit_exceeded`, type `insufficient_quota`), 500, 503. There is no 402.

**A limit at OpenAI** ([spend limits](https://developers.openai.com/api/docs/guides/spend-limits)): monthly, for an organization, a project or one key. A hard limit answers 429 with `organization_spend_limit_exceeded`, `project_spend_limit_exceeded` or `api_key_spend_limit_exceeded`. "Enforcement is not instantaneous, so recorded spend can slightly exceed the configured amount." Forum posts from 2026 say some of these limits only send a mail; the official page says otherwise. Not settled.

## Gemini

**Format.** Google's OpenAI-compatible address is `https://generativelanguage.googleapis.com/v1beta/openai/`; "Support for the OpenAI libraries is still in beta" and "Gemini 3 supports OpenAI compatibility for thought signatures in chat completion APIs" ([page](https://aistudio.google.com/docs/openai)). How the signature travels there is not on that page. Pi 1.11.0's chat code has no handling for a Google signature (source), while its own Google code keeps and returns them (source). Part 1 measured that Pi's Google provider follows a changed base address. So the native format is the safer one.

**Model list.** `GET /v1beta/models` has `inputTokenLimit` and `outputTokenLimit` ([reference](https://aistudio.google.com/api-reference/models)). No price.

**Prices** ([pricing](https://aistudio.google.com/docs/pricing)), HTML only, output includes thinking.

| Model | Input | Cached | Output |
|---|---|---|---|
| Gemini 4 Carbon | 4 | 0.20 | 20 |
| Gemini 4 Neon | 3 | 0.15 | 15 |
| Gemini 4 Hydrogen | 1.50 | 0.075 | 7.50 |
| Gemini 3.8 Flash, 3.6 Flash | 0.75 | 0.075 | 3.75 |
| Gemini 3.5 Flash-Lite | 0.30 | 0.03 | 2.50 |
| Gemini 3.1 Flash-Lite | 0.25 (audio 0.50) | | 1.50 |
| Gemini 3.1 Pro Preview | 2, above 200,000 tokens 4 | | 12, above 18 |

- **3.8 Flash and 3.6 Flash double on 2027-01-01**: 1.50, 0.15 and 7.50.
- **From 2027-01-12 cache writes on Gemini 4 cost 1.25 times input.**
- Search costs $14 per 1,000. Some models have a free tier.

**Usage** ([reference](https://aistudio.google.com/api-reference/generate-content)): `usageMetadata` with `promptTokenCount`, `cachedContentTokenCount` (part of the prompt), `candidatesTokenCount`, `thoughtsTokenCount` (separate), `toolUsePromptTokenCount`, and `totalTokenCount` = "prompt + tool-use prompt + thoughts + response candidates". `serviceTier` unspecified means standard.

**Cap on output.** `maxOutputTokens`; it includes thinking ([thinking](https://aistudio.google.com/docs/thinking)). **Images**: 258 tokens for a small one, else 258 per tile of 768 by 768 ([tokens](https://aistudio.google.com/docs/tokens)).

**Errors** ([errors](https://aistudio.google.com/docs/api-errors)): 401 bad key, 402 `payment_required` when prepaid credit is empty, 403 permission or billing, 429 rate or `quota_exceeded`, 503, 504.

**A limit at Google.** A monthly spend cap for each project, set in AI Studio under Spend. Billing data can be about 10 minutes behind, so it can be passed ([Google's announcement](https://blog.google/innovation-and-ai/technology/developers-tools/more-control-over-gemini-api-costs/) and [billing](https://ai.google.dev/gemini-api/docs/billing), both read through a search result, not in full).

## OpenRouter

**Model list with prices.** `GET https://openrouter.ai/api/v1/models` ([models](https://openrouter.ai/docs/guides/overview/models)): `context_length`, `top_provider.max_completion_tokens`, `supported_parameters`, and `pricing` as text in dollars **per token**: `prompt`, `completion`, `request`, `image`, `web_search`, `internal_reasoning`, `input_cache_read`, `input_cache_write`, and `overrides` for long prompts and times of day. `-1` means no fixed price. The examples send no key; the reference does not say plainly that none is needed.

**Usage.** Always in the answer, with `cost` ("total charged") and token details; `stream_options` is no longer needed ([usage](https://openrouter.ai/docs/use-cases/usage-accounting)). In a stream it comes just before `[DONE]`; comment lines such as `: OPENROUTER PROCESSING` come between. Leaving a stream stops the bill only at some providers, and not at Google, Bedrock, Groq or Mistral ([streaming](https://openrouter.ai/docs/api/reference/streaming)).

**One model, several prices.** Providers charge differently for one model. `provider.max_price {prompt, completion}`, in dollars per million, is a hard limit, and `require_parameters` picks only providers that obey every parameter sent ([routing](https://openrouter.ai/docs/guides/routing/provider-selection)).

`max_price` also takes `request`, the most for each request, and `image`, the most for each image. A provider that lists no price for each request counts as 0, so a maximum of 0 never leaves it out. **No maximum for writing into the cache is named**, so for that the relay relies on the saved price. The relay always sends all four: `request` is the saved price for each call or 0, and `image` is 0, since no image is ever sent (same page, section "Max Price", looked up again on 2026-12-23).

**Cap on output.** `max_tokens` covers thinking and the visible answer "on most providers". `reasoning_details` must go back unchanged in the next call.

**Errors** ([errors](https://openrouter.ai/docs/api/reference/errors-and-debugging)): 401, 402 no credit, 403, 408, 429, 502, 503. An error can also arrive inside a 200 stream, with `finish_reason: "error"`.

## Claude, with an API key

**Prices** ([pricing](https://platform.claude.com/docs/en/about-claude/pricing)), HTML and markdown only.

| Model | Input | Cached | Cache write (5 min) | Output |
|---|---|---|---|---|
| Fable 5.2 | 8 | 0.20 | 10 | 40 |
| Opus 5.6, 5.5 | 4 | 0.20 | 5 | 20 |
| Sonnet 5.6, 5.5 | 2 | 0.10 | 2.50 | 10 |
| Haiku 5.5, prompts to 100,000 | 0.10 | 0.01 | 0.125 | 0.50 |
| Haiku 5.5, longer prompts | 0.50 | 0.05 | 0.625 | 2.50 |
| Haiku 4.5 | 1 | 0.10 | 1.25 | 5 |

A one-hour cache write costs twice input. Fast mode costs twice, US-only processing 1.1 times, web search $10 per 1,000 plus the text it finds. An image costs at most 4,784 tokens on Claude 4.7 and later, 1,568 before ([vision](https://platform.claude.com/docs/en/build-with-claude/vision)).

**Model list.** `GET /v1/models` has `max_input_tokens` and `max_tokens`, no price ([reference](https://platform.claude.com/docs/en/api/models/list)).

**Counting first.** `POST /v1/messages/count_tokens` ([token counting](https://platform.claude.com/docs/en/build-with-claude/token-counting)).

**Errors** ([errors](https://platform.claude.com/docs/en/api/errors), [limits](https://platform.claude.com/docs/en/api/rate-limits)): 401, 402 `billing_error`, 429, 529, and errors inside a 200 stream. A monthly limit you set yourself answers **400** with "You have reached your specified API usage limits". The limit of your account's tier answers 429 with `enforced_spend_limit_reached` and no `retry-after`.

**What Claude Code reports.** `total_cost_usd` is an estimate made on the machine from a price table inside the program. It comes only in the last `result` message; a run that is stopped or crashes gives none ([cost tracking](https://code.claude.com/docs/en/agent-sdk/cost-tracking)).

**`--max-budget-usd`** is checked after an answer has arrived, so it can be passed by one answer and by running subagents ([agent loop](https://code.claude.com/docs/en/agent-sdk/agent-loop)).

**A gateway is officially supported.** `ANTHROPIC_BASE_URL` with a token of the gateway's own is documented, and enforcing budgets is one of its named purposes ([gateway](https://code.claude.com/docs/en/llm-gateway), [connect](https://code.claude.com/docs/en/llm-gateway-connect), [protocol](https://code.claude.com/docs/en/llm-gateway-protocol), [rollout](https://code.claude.com/docs/en/llm-gateway-rollout)). It must:
- serve `POST /v1/messages`, and stream without holding anything back, pings included;
- pass the body, `anthropic-beta` and `anthropic-version` on unchanged. Changing the body breaks thinking signatures and the cache;
- pass errors back unchanged. `/v1/messages/count_tokens` may answer 404.

"Some background sub-calls request a built-in ID regardless of the override", so a wake can ask for a model nobody chose.

**How a gateway says "money used up".** A 429 with `x-should-retry: false`; Claude Code then shows the message and does not retry ([errors](https://code.claude.com/docs/en/errors)). How it treats a 402 was not found.

**Useful variables:** `CLAUDE_CODE_MAX_OUTPUT_TOKENS`, `CLAUDE_CODE_MAX_RETRIES` (10), `FORCE_PROMPT_CACHING_5M`, `ANTHROPIC_DEFAULT_HAIKU_MODEL`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`. `WebFetch` asks `api.anthropic.com` directly whether a site is safe; the setting `skipWebFetchPreflight` turns that off.

## Price lists a program can read

1. OpenRouter's model list, above. Live. Its prices for a model from OpenAI, Google or Anthropic are OpenRouter's, not the maker's.
2. The list inside the pinned Pi package: `node_modules/@earendil-works/pi-ai/dist/providers/data/{openai,google,anthropic}.json`, made on 2026-12-21. Input, output, cache read, cache write, steps for long prompts, context size. No network needed. It is an inner file of the package, not a promised interface, and only as fresh as our pin.

They do not agree, and neither is always right:

| | Maker's page | OpenRouter (in Pi's copy) | Pi's list |
|---|---|---|---|
| Gemini 3.8 Flash input, December | 0.75 | 0.825 | 1.50 (the January price) |
| Gemini 3.8 Flash output, December | 3.75 | 4.125 | 7.50 |
| Gemini 4 cache write from 2027-01-12 | 1.25 times input | 0 | 0 |

So no list can be trusted alone. A list may fill in a form; a person confirms it.

## Not confirmed

- Whether any provider bills a stream that the caller leaves, beyond OpenRouter's list.
- Whether OpenAI's counting address is free.
- Which responses event carries usage, from OpenAI's own page.
- What `service_tier: "auto"` means for a project whose default is not standard.
- How a Gemini signature travels in the OpenAI-compatible format, and whether `completion_tokens` there includes thinking.
- Whether Claude Code retries a 402, and what our adapter makes of a gateway's 429.
- Whether OpenAI's hard limits always stop calls, and how far Google's cap can be passed.
- Whether every provider behind OpenRouter obeys the cap on output for thinking.
