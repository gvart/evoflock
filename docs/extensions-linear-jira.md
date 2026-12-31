# What Linear and Jira offer

For `keeper/extensions/linear` and `keeper/extensions/jira`. Looked up on 2026-12-31 in Linear's and
Atlassian's documentation and in what other clients publish about these servers. Both list their tools only to somebody who signed
in, and nobody has signed in there from Evoflock yet. So the marks for reading and the names in the answers are to be checked with a
real account.

## Linear

`https://mcp.linear.app/mcp`. Linear has just added a second set of tools beside the one the extension uses. A list published on
2026-12-28 holds both, so which of them a sign-in gets has to be seen.

| | Only reads | Changes something |
| --- | --- | --- |
| The set the extension uses | `list_issues`, `get_issue`, `list_comments`, `list_issue_statuses`, `list_issue_labels`, `list_projects`, `get_project`, `list_teams`, `list_users`, `list_cycles`, `list_documents` and more | `save_issue`, `save_comment`, `save_project`, `save_document`, `delete_comment` and more |
| The new one | `ListIssues`, `RetrieveEntities`, `SearchEntities`, `DescribeEntityTypes`, `SuggestIssueProperties`, `GetCurrentUser` and more | not seen |

- How the new names are written (capitals) is a guess: the list has them in small letters only. Their inputs are partly objects.
- `list_issues` takes `assignee: "me"`, one `state` (a kind such as `started`, a name or an id), `label`, `query` and `limit`.
- An issue's `id` in the answers is its key, such as `WEB-214`, and `status` is plain text. That `assignee` is a plain name is not seen.
- One state only can be asked for, so finished ones are left out by their kind (`statusType`), which is not seen either. Without it
  they would be counted too.
- That `list_projects` answers with `projects`, each with `id` and `name`, is not seen.
- `priority` counts from 1 (urgent) to 4 (low), with 0 for none; Jira gives a name such as `High`. The files turn both into
  1 to 4 bars, 4 for the most urgent. Labels are plain texts. None of this is seen.
- `https://mcp.linear.app/mcp/readonly` is the same server without the tools that change something.

## Jira

`https://mcp.atlassian.com/v2/mcp`. It shows a few tools at once; the others are found with `discover` and used through `executeRead`,
`executeWrite` and `executeDestructive`. With `?tools=all` it lists every one.

| Only reads | Changes something |
| --- | --- |
| Shown at once: `getAccessibleAtlassianResources`, `atlassianUserInfo`, `searchJiraIssuesUsingJql`, `getJiraIssue`, `listJiraIssueComments` | Shown at once: `createJiraIssue`, `editJiraIssue`, `transitionJiraIssue`, `addOrEditJiraIssueComment` |
| Through `executeRead`: `listJiraProjects`, `listJiraIssueTransitions`, `listJiraStatuses`, `listJiraBoards`, `getJiraBoardSprintData` and more | Through `executeWrite`: `createJiraIssueLink`, `manageJiraSprint`, `watchJiraIssue` and more |

- Every tool wants a `cloudId`, the number of the site, which `getAccessibleAtlassianResources` gives. So a site is
  chosen once, at the sign-in. Whether the answer itself is the list, as the extension takes it, is not seen.
- `listJiraProjects` is not among the tools shown at once, so reads go to the address with `?tools=all`. What it answers with is not
  seen: the extension looks at `values` and `projects`.
- A link has the site as the first part of its host: `https://<site>.atlassian.net/browse/SHOP-482`.
- A search answers with `issues.nodes[]`, the fields of each below `fields` (`summary`, `status.name`, `assignee`). One issue was seen in
  two different forms, so a card is better filled by a search for its key.
- What comes from a link or from `@` goes into Jira's query language. The home only lets harmless letters through (docs/extensions.md).
- People report to Atlassian that a search gives only five issues and no way to the next ones (JRACLOUD-99221). Until that is
  mended, the tile and the strip can show too few.
- People also report that the `fields` one asks for are not always followed (JRACLOUD-99274), so priority and labels may be missing.
- Deleting is switched off at Atlassian unless an administrator allows it, and our sign-in does not ask for it.

What the extension asks:

| For | Query |
| --- | --- |
| Mine: tile, first minute, news | `assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC` |
| The strip of a project | `project = "{project}" AND (statusCategory != Done OR updated >= -14d) ORDER BY updated DESC` |
| Open per day | `project = "{project}" AND statusCategory != Done ORDER BY updated DESC`, every hour. The home keeps the count |
| A card | `key = "{key}"` |
| `@` | `text ~ "{q}*" ORDER BY updated DESC` |
| Start by a label | `labels = evoflock AND statusCategory != Done` |

The states of an issue as segments (`stages`): Linear's card asks for the states of the issue's team with `list_issue_statuses`. That it
answers with `name` and `type` for each, and that an issue names its team, is not seen. Jira's card has none yet: what `listJiraStatuses`
wants to be given stands in no document, so that waits for the first sign-in.
