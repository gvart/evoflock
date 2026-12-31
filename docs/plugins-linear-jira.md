# What Linear and Jira offer

For `keeper/plugins/linear`, and for the plugin of Jira, which waits for the format (below). Looked up on 2026-12-31 in Linear's and
Atlassian's documentation and in what other clients publish about these servers. Both list their tools only to somebody who signed
in, and nobody has signed in there from Evoflock yet. So the marks for reading and the names in the answers are to be checked with a
real account.

## Linear

`https://mcp.linear.app/mcp`. Linear has just added a second set of tools beside the one the plugin uses. A list published on
2026-12-28 holds both, so which of them a sign-in gets has to be seen.

| | Only reads | Changes something |
| --- | --- | --- |
| The set the plugin uses | `list_issues`, `get_issue`, `list_comments`, `list_issue_statuses`, `list_issue_labels`, `list_projects`, `get_project`, `list_teams`, `list_users`, `list_cycles`, `list_documents` and more | `save_issue`, `save_comment`, `save_project`, `save_document`, `delete_comment` and more |
| The new one | `ListIssues`, `RetrieveEntities`, `SearchEntities`, `DescribeEntityTypes`, `SuggestIssueProperties`, `GetCurrentUser` and more | not seen |

- How the new names are written (capitals) is a guess: the list has them in small letters only. Their inputs are partly objects.
- `list_issues` takes `assignee: "me"`, one `state` (a kind such as `started`, a name or an id), `label`, `query` and `limit`.
- An issue's `id` in the answers is its key, such as `WEB-214`, and `status` is plain text. That `assignee` is a plain name is not seen.
- One state only can be asked for, so the tile counts what has begun. The board shows finished ones too.
- `https://mcp.linear.app/mcp/readonly` is the same server without the tools that change something.

## Jira

`https://mcp.atlassian.com/v2/mcp`. It shows a few tools at once; the others are found with `discover` and used through `executeRead`,
`executeWrite` and `executeDestructive`. With `?tools=all` it lists every one.

| Only reads | Changes something |
| --- | --- |
| Shown at once: `getAccessibleAtlassianResources`, `atlassianUserInfo`, `searchJiraIssuesUsingJql`, `getJiraIssue`, `listJiraIssueComments` | Shown at once: `createJiraIssue`, `editJiraIssue`, `transitionJiraIssue`, `addOrEditJiraIssueComment` |
| Through `executeRead`: `listJiraProjects`, `listJiraIssueTransitions`, `listJiraStatuses`, `listJiraBoards`, `getJiraBoardSprintData` and more | Through `executeWrite`: `createJiraIssueLink`, `manageJiraSprint`, `watchJiraIssue` and more |

- Every tool wants a `cloudId`, the number of the site, which `getAccessibleAtlassianResources` gives. So a read needs a value that is
  chosen once, at the sign-in.
- A link has the site as the first part of its host: `https://<site>.atlassian.net/browse/SHOP-482`. A card's link cannot say that yet.
- A search answers with `issues.nodes[]`, the fields of each below `fields` (`summary`, `status.name`, `assignee`). One issue was seen in
  two different forms, so a card is better filled by a search for its key.
- What comes from a link or from `@` goes into Jira's query language. Its `"` and `\` must be made harmless first.
- People report to Atlassian that a search gives only five issues and no way to the next ones (JRACLOUD-99221).
- Deleting is switched off at Atlassian unless an administrator allows it, and our sign-in does not ask for it.

What the plugin will ask, once the format can say it:

| For | Query |
| --- | --- |
| Mine: tile, first minute, news | `assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC` |
| The strip of a project | `project = "{project}" AND (statusCategory != Done OR updated >= -14d) ORDER BY updated DESC` |
| A card | `key = "{key}"` |
| `@` | `text ~ "{q}*" ORDER BY updated DESC` |
| Start by a label | `labels = evoflock AND statusCategory != Done` |
