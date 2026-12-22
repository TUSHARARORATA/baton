<div align="center">

<img src="assets/icons/baton.svg" alt="" width="72">

# Baton: sourced handover briefs for Jira

**When work changes hands, the context goes with it. Baton reads a Jira issue and lists what was decided, what is still open and what blocks the work. Every line links to the comment it came from.**

Codegeist 2026 (Atlassian) · Forge app · Jira issue panel · reassignment trigger · Rovo agent · 13 tests

[**Watch the 2½-min demo**](https://youtu.be/1idLF7tnsGQ) ·
[**Pitch deck**](docs/Baton-Pitch.pdf) ·
[**How it works**](#5-how-it-works) ·
[**Try it**](#4-try-it)

<a href="https://youtu.be/1idLF7tnsGQ">
  <img src="docs/img/video-poster.png" alt="Demo video: Tushar hands a Jira story to Alana, Baton posts a sourced brief, the issue panel shows decisions, questions and blockers, and the Rovo agent answers with sources" width="820">
</a>

<sub>▶ Click the picture to watch the demo on YouTube (captions in <a href="docs/video/baton-demo.vtt"><code>baton-demo.vtt</code></a>). Every frame is the real app on a real Jira Cloud site.</sub>

</div>

---

## Contents

1. [The problem](#1-the-problem)
2. [What Baton does](#2-what-baton-does)
3. [See it](#3-see-it)
4. [Try it](#4-try-it)
5. [How it works](#5-how-it-works)
6. [Results on a real story](#6-results-on-a-real-story)
7. [Project layout](#7-project-layout)
8. [Honest limits and next steps](#8-honest-limits-and-next-steps)

---

## 1. The problem

| | |
|---|---|
| **25%+** | of the work week is spent searching for information |
| **2.4 billion hours** | lost by Fortune 500 teams to searching for information |

<sub>Source: Atlassian, State of Teams 2025, as reported on the [Atlassian blog](https://www.atlassian.com/blog/innovation/how-the-atlassian-system-of-work-connects-distributed-teams). The figures are self-reported by the people surveyed.</sub>

The worst moment is a **handover**. Someone goes on leave, a ticket is reassigned or a new team picks up the work. The decisions are buried in a long comment thread. The new owner either reads everything or asks around. Both cost time, and things get missed.

## 2. What Baton does

| Part | What you get |
|---|---|
| **Issue panel** | A handover **health score** (0 to 100) plus: decisions (who and when), open questions, questions already answered by a later decision, blockers, related pages, PRs and issues, and recent changes. **Every line has a source link.** A "fix before handing over" list says what to sort out first. |
| **Reassignment trigger** | When the assignee changes, Baton posts the brief as a comment that **@mentions the new owner**, so it arrives as a notification. It also keeps a handover history. |
| **Ask the previous owner** | The new owner types a question in the panel. Baton posts it as a comment that @mentions the previous owner. |
| **Rovo agent** | "Brief me on this issue", "What is still unanswered?", "What should I fix first?" The agent calls Baton's actions to get the same sourced facts, and asks before it posts anything. |

## 3. See it

| The handover comment, posted on reassignment | The issue panel |
|---|---|
| ![Baton's comment mentions Alana with decisions, open questions and blockers, each with a source link](docs/img/handover-comment.jpg) | ![Baton panel: health 80/100, decisions, open and answered questions, blockers](docs/img/panel.jpg) |
| **The Rovo agent: what to fix first** | **13 tests passing** |
| ![Rovo chat with the Baton agent: health score 80/100 and two fixes, each linked](docs/img/rovo-agent.jpg) | ![npm test output: 13 passing](docs/img/tests.jpg) |

<p align="center"><img src="docs/img/panel-scroll.gif" alt="Animation: scrolling through the Baton panel from the health score to the fix list and the ask-the-previous-owner box" width="720"></p>

## 4. Try it

**Watch first:** the [demo video](https://youtu.be/1idLF7tnsGQ) ([mp4 copy](docs/video/baton-demo.mp4)) (2 min 22 s).

**Install on your own Jira Cloud site** (Node.js 22 and the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/)):

```bash
git clone https://github.com/TUSHARARORATA/baton.git
cd baton
npm install
npm test                      # 13 tests for the rules engine
forge register                # gives the app your own app id
forge deploy
forge install --product jira  # pick your site
```

Then open any Jira issue that has a few comments → **Apps** (or "View app actions") → **Baton handover brief**. Reassign the issue to see the handover comment. With Rovo turned on, open Rovo chat and pick the **Baton** agent.

## 5. How it works

```mermaid
flowchart LR
  A[Jira issue<br/>comments · changelog · links] --> R[Rules engine<br/>src/brief.js]
  T[Trigger<br/>avi:jira:assigned:issue] --> R
  R --> P[Issue panel<br/>UI Kit]
  R --> C[Handover comment<br/>@mentions new owner]
  R --> G[Rovo agent<br/>3 actions]
  C --> S[(Forge storage<br/>handover history)]
```

- **One rules engine, three surfaces.** The panel, the trigger comment and the Rovo actions all call `buildBrief()`, so they always agree.
- **Decisions:** sentences with decision words ("decided", "we'll go with", "agreed", "rejected", "instead of" …).
- **Open questions:** a question with no later reply from someone else, and no later decision that covers it. When a later decision covers it, Baton moves it to "already answered" and links the answer.
- **Blockers:** open "is blocked by" links, plus "blocked by / waiting on / depends on" in recent comments.
- **Related:** issue links, Confluence pages and pull requests from remote links.
- **Health score:** starts at 100. Points come off for a thin description, no acceptance criteria, open questions, unresolved blockers, discussion with no recorded decision, and nothing linked.
- **Never quotes itself:** comments written by apps (including Baton's own handover comment) are skipped.
- **Forge modules:** `jira:issuePanel` (UI Kit), `trigger`, `rovo:agent`, three `action`s (`get-handover-brief`, `search-issue-history`, `ask-previous-owner`), Forge storage.
- **Scopes:** `read:jira-work`, `write:jira-work`, `read:jira-user`, `storage:app`. Runs on Atlassian. No external services, and no data leaves Atlassian.

## 6. Results on a real story

The demo story PAY-2 ("Retry failed card payments automatically") on a Jira Cloud site:

| Input | Baton found |
|---|---|
| 6 comments, 2 issue links, a Confluence page and a PR link | **3 decisions** (each with author, date and link) |
| | **1 open question** (alert threshold owner) and **1 answered question** (fixed delay vs backoff, closed by a later decision) |
| | **2 blockers** (the PAY-1 link and a "blocked by" comment) |
| | **Health 80/100, "Mostly ready"**, with 2 fixes listed |

The Rovo agent, asked "What is the handover health score and what should Alana fix first?", answered 80/100 and the same two fixes, with links.

## 7. Project layout

| Path | What it is |
|---|---|
| `manifest.yml` | Forge modules, scopes and the Rovo agent prompt |
| `src/brief.js` | The rules engine (no I/O, fully tested) |
| `src/jira.js` | Jira REST calls: issue, comments, changelog, remote links, posting comments |
| `src/index.js` | Resolver, reassignment trigger, Rovo action handlers |
| `src/frontend/index.jsx` | The issue panel (UI Kit) |
| `test/brief.test.js` | 13 tests (`node --test`) |
| `docs/` | Demo video, captions, pitch deck and images |

## 8. Honest limits and next steps

- **Baton only reads what is written in Jira.** A decision made in a call and never written down cannot be found. The fix list asks you to write it down.
- **Decisions and questions are found with keyword rules, not AI.** That makes them repeatable and testable, but unusual wording can be missed. The Rovo agent adds language understanding on top, using the same sourced facts.
- **Next:** summaries of linked Confluence pages and Bitbucket PRs in the brief, team-level handover health across a board, and a Marketplace listing.

---

<sub>Built by Tushar Arora for Codegeist 2026. MIT licence.</sub>
