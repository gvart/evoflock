# Probe results

Produced by `node probe/claude-probe.ts` (one `claude -p --model haiku` call, three Bash calls). Claude Code 2.1.353, Node v25.4.0.

| Fact | Mac | Pi |
|---|---|---|
| Utilization scale (`rate_limit_info.unifiedWindows.*.utilization`) | `unknown`, leaning `1` (fraction). Readings: five_hour 0.02, seven_day 0. A value of 0.02 is ambiguous (2% as a fraction, or 0.02% as a percent); not confirmed. | |
| `resetsAt` format | unix seconds (e.g. 1797811200) | |
| Window fields | `utilization`, `resetsAt`, `status` ("allowed") | |
| Usage events per wake | 1 `rate_limit_event` per call | |
| Other event types (counts) | system/init 1, assistant 4, user 3, result/success 1 | |
| Thinking visibility | no thinking blocks emitted (0), so no thinking text | |
| `total_cost_usd` | ~0.0025 | |
| Peak child RSS | ~168 MB (sampled every 200 ms via `ps`) | |
| Login via `CLAUDE_CODE_OAUTH_TOKEN` | no (login came from the local Claude Code session) | |

Notes:
- `unknown` for the scale does not block later tasks. Re-probe when utilization is clearly above 1% to settle it.
- The probe deletes `ANTHROPIC_API_KEY` from the child env and never prints the token.
- Pi column is filled in by Task 11.
