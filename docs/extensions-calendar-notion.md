# What Google Calendar and Notion offer

For the extensions in `keeper/extensions/google-calendar` and `keeper/extensions/notion`. Looked up on 2026-12-31.

## Google Calendar

From `tools/list` of `calendarmcp.googleapis.com/mcp/v1`, which answers without a sign-in. Reading is what the server marks as reading.

| Only reads | Changes something |
| --- | --- |
| `list_events`, `get_event`, `search_events`, `list_calendars`, `suggest_time` | `create_event`, `update_event`, `respond_to_event`, `delete_event` |

- All homes together have 5,000 requests a day, so the extension asks once an hour, and when somebody looks at most every 10
  minutes. Nothing is written down (`keep: false`).
- `list_events` without times gives the next 7 days. A whole day has `start.date`, anything else `start.dateTime`. The field
  `from` holds only the second, so whole days start no brief and hold no question.
- The link of an event holds its id and its calendar in base64 (`eid`). Only the id is used, as the calendar seems to stand there
  in a short form (not checked). So a link to an event in a second calendar gets no card.
- "A new item" would also be an event that merely comes within the 7 days, so there is no start for new events.
- An event marked as free holds no questions (`busy.not`). Google leaves the field empty for an ordinary event, which counts as busy.
- An event's card shows the hours around it from the list of the next 7 days, so it costs no further request. An event later than
  that has none. "Moved or changed" looks at the title, the times and the place, not at who answered.

## Notion

From Notion's documentation, not from the server: it lists its tools only to somebody who signed in. The marks for reading, and
the names in the answers (`results`, `metadata.type`, `page_last_edited_at`), are to be checked with a real account.

| Only reads | Changes something |
| --- | --- |
| `notion-search`, `notion-fetch`, `notion-list-recent-pages` and the lists of favourite, shared and private pages, `notion-list-page-backlinks`, `notion-get-comments`, `notion-get-users`, `notion-get-teams`, `notion-query-data-sources` | `notion-create-pages`, `notion-update-page`, `notion-move-pages`, `notion-duplicate-page`, `notion-create-database`, `notion-create-comment`, `notion-delete-pages` and more |

- Recent pages are those that were opened, not those that changed. Sorting a search by the last change needs a Business plan at
  Notion. So the start and the news come from the pages that a person pins to a project.
- `notion-fetch` answers with one page, which counts as a list of one (`items: "."`).
- Notion signs the addresses of uploaded pictures anew, so "a pinned page changed" looks only at the title and the time of the last
  edit. The hosts of covers in `reaches` are from memory and to be checked; a cover from any other host is left out.
- Save to Notion makes a new page. Without a place given, Notion puts it among the person's private pages.
- Newer documentation calls the lists `notion-list-pages` with a `source`; the older names still work for those who know them.
- Links are `app.notion.com/p/…` since June 2026; `www.notion.so/…` still opens.
