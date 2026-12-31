# fal

Its tool server is `https://mcp.fal.ai/mcp-relay`. The tools are those of [fal's docs](https://fal.ai/docs/documentation/setting-up/mcp), read in December 2026. Nobody has signed in there from Evoflock yet, so which of them carry the mark for reading, and the fields that `get_pricing` answers with, are not seen.

| Tool | What it does | Counts as |
| --- | --- | --- |
| `search_models`, `recommend_model`, `get_model_schema`, `search_docs` | find a model and its inputs | reading |
| `get_pricing` | what a model costs (fal's page also names `estimate_cost`) | reading |
| `check_job`, `get_job_result` | how far a run is, and what came out | reading |
| `run_model`, `submit_job` | make something | **costs money**, never a read |
| `upload_file`, `cancel_job` | bring a file, stop a run | changing |

Its docs name no tool that lists past runs or money spent. So there is no panel and no widget here: both need the home's own record of what it ran.
