# fal

Its tool server is `https://mcp.fal.ai/mcp-relay`. The tools are those of [fal's docs](https://fal.ai/docs/documentation/setting-up/mcp), read in December 2026. Nobody has signed in there from Evoflock yet, so which of them carry the mark for reading, and the fields that `get_pricing` answers with, are not seen.

| Tool | What it does | Counts as |
| --- | --- | --- |
| `search_models`, `recommend_model`, `get_model_schema`, `search_docs` | find a model and its inputs | reading |
| `get_pricing` | what a model costs (fal's page also names `estimate_cost`) | reading |
| `check_job`, `get_job_result` | how far a run is, and what came out | reading |
| `run_model`, `submit_job` | make something | **costs money**, never a read |
| `upload_file`, `cancel_job` | bring a file, stop a run | changing |

- Its docs name no tool that lists past runs or money spent. So the panel reads the home's own record of its calls. The widget (spent this week, of a limit) waits until that record says its sums.
- The card of a run is made by the call: the price before the yes, the state while it runs, then the film or picture. What comes out has another shape for each kind of model, so `film` and `picture` look in the usual places. Sound has no block yet.
- `get_pricing` tells the price of a unit, such as a second, not of the whole run.
