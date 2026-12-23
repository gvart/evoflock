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

Not measured yet: what is left running after an abort during a long command, OpenAI and Gemini called directly, and Claude Code with an API key and `ANTHROPIC_BASE_URL`.
