# Baton: sourced handover briefs for Jira

When a Jira issue changes hands, the new owner gets the context with it.

Baton is a Forge app for Jira. It reads an issue's comments, history and links, and builds a **handover brief**: what was decided, what is still open, what blocks it and where the related pages and PRs are. **Every line links back to the comment or link it came from**, so nothing is made up and you can check it in one click.

## What it does

| Part | Forge module | What you get |
|---|---|---|
| Issue panel | `jira:issuePanel` (UI Kit) | Handover health score (0–100) plus decisions, open questions, questions already answered, blockers, related pages/PRs/issues and recent changes, each with a source link. There is also a "fix before handing over" list. |
| Reassignment trigger | `trigger` on `avi:jira:assigned:issue` | When an issue is reassigned, Baton posts a comment that @mentions the new owner with the brief and its sources. It also keeps a handover history in Forge storage. |
| Ask the previous owner | resolver + `write:jira-work` | The new owner types a question in the panel, and Baton posts it as a comment that @mentions the previous owner. |
| Rovo agent | `rovo:agent` + 3 `action` modules | "Brief me on PAY-2", "What was decided and why?", "Search this issue's history for X". With your confirmation, it can also ask the previous owner. The agent always cites its sources. |

## How it works

`src/brief.js` is a small, deterministic rules engine with no LLM, so its output can be tested and repeated:

- **Decisions:** sentences with decision words ("decided", "we'll go with", "agreed", "rejected", "instead of" and so on).
- **Open questions:** questions with no later reply from someone else, and no later decision that covers them.
- **Answered questions:** questions that a later decision answers. Both are linked.
- **Blockers:** open "is blocked by" links, plus "blocked by / waiting on" in the latest comments.
- **Related:** issue links, Confluence pages and PRs from remote links.
- **Health score:** starts at 100. Points come off for a thin description, missing acceptance criteria, open questions, unresolved blockers, discussion with no recorded decision, and nothing linked.

The Rovo agent does the language part. It calls Baton's actions to get the facts and keeps their links.

## Run it

```bash
npm install
npm test            # 12 unit tests for the rules engine
forge register      # once, to give the app your own app id
forge deploy
forge install --product jira
```

Scopes: `read:jira-work`, `write:jira-work`, `read:jira-user`, `storage:app`. Baton runs entirely on Atlassian (Forge) and sends no data out.

## Built for

Codegeist 2026 (Atlassian), theme: "context".
