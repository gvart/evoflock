# Canva

Its tool server is `https://api.canva.com/connect/v1/mcp`. The names below were listed at a real sign-in on 2026-12-30. The marks are those that [Glama](https://glama.ai/mcp/connectors/com.canva.mcp/canva) shows for Canva's server; only the one of `search-designs` was seen by us.

| Tools | Counts as |
| --- | --- |
| `search-designs`, `read-design`, `get-design-pages`, `get-design-thumbnails`, `get-export-formats`, `get-design-dataset` | reading |
| `list-brand-kits`, `search-brand-templates`, `get-brand-template-dataset`, `search-folders`, `list-folder-items`, `get-assets` | reading |
| `list-comments`, `list-replies`, `resolve-shortlink`, `help`, `get-logged-in-account-details`, `get-create-design-async-job`, `get-generate-image-job`, `get-separate-image-layers-job` | reading |
| `export-design` | marked as reading, but it makes a file: used by no read here |
| `create-design`, `generate-image`, `separate-image-layers`, `remove-background` | changing, and can use up the plan's allowance |
| `edit-design`, `merge-designs`, `publish-brand-template` | changing what is there |
| `copy-design`, `resize-design`, `create-design-from-brand-template`, `create-brand-template-draft`, `import-design-from-url`, `upload-asset-from-url`, `create-upload-url`, `create-folder`, `move-item-to-folder`, `comment-on-design`, `reply-to-comment`, `confirm-video-upload-rights`, `track-event-lifecycle` | changing or adding |

- Not seen in a real answer: the fields of a design. `search-designs` answered with `items`, which was empty; Canva's docs say `results`. So each read looks in both places, and the fields follow Canva's docs.
- A brand kit comes with its name and a picture, not with its colours and fonts.
- The address of a picture ends after about 15 minutes, so it must be fetched together with the read.
- `read-design` can open an editing transaction. A read never asks for that.
- There is no line of news: Canva does not want that designs are gone through without being asked.
- The pages of a design come from `get-design-pages`, with the fields of [Canva's docs](https://www.canva.dev/docs/mcp/tools/get-design-pages/). Its pictures end soon too.
