// Jira data access for Baton. Panel and Rovo calls run as the USER (permission-aware:
// people only ever see context they are allowed to see). The trigger runs as the app.
import api, { route } from '@forge/api';

const { buildBrief } = require('./brief');

async function getJson(requester, r) {
  const res = await requester.requestJira(r, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Jira ${res.status}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

let cachedBase = null;
export async function baseUrl() {
  if (cachedBase) return cachedBase;
  const info = await getJson(api.asApp(), route`/rest/api/3/serverInfo`);
  cachedBase = (info.baseUrl || '').replace(/\/$/, '');
  return cachedBase;
}

function requester(asUser) {
  return asUser ? api.asUser() : api.asApp();
}

/** Fetch everything Baton needs and build the sourced brief. */
export async function loadBrief(issueKey, { asUser = true } = {}) {
  const r = requester(asUser);
  const fields = 'summary,status,assignee,description,issuelinks,reporter,created,updated';
  const [issue, comments, remoteLinks, base] = await Promise.all([
    getJson(r, route`/rest/api/3/issue/${issueKey}?fields=${fields}&expand=changelog`),
    getJson(r, route`/rest/api/3/issue/${issueKey}/comment?orderBy=created&maxResults=100`),
    getJson(r, route`/rest/api/3/issue/${issueKey}/remotelink`).catch(() => []),
    baseUrl(),
  ]);
  // Changelog in the issue response is capped; fetch the full history when there is more.
  if (issue.changelog && issue.changelog.total > (issue.changelog.histories || []).length) {
    const full = await getJson(r, route`/rest/api/3/issue/${issueKey}/changelog?maxResults=100`);
    issue.changelog.histories = full.values || issue.changelog.histories;
  }
  return buildBrief({ issue, comments: comments.comments || [], remoteLinks, baseUrl: base });
}

/** Search all comments of an issue (for "why did we…?" questions). Each hit keeps its link. */
export async function searchHistory(issueKey, query, { asUser = true } = {}) {
  const r = requester(asUser);
  const [data, base] = await Promise.all([
    getJson(r, route`/rest/api/3/issue/${issueKey}/comment?orderBy=created&maxResults=100`),
    baseUrl(),
  ]);
  const { normaliseComments } = require('./brief');
  const all = normaliseComments(data.comments || [], base, issueKey);
  const words = (query || '').toLowerCase().split(/\W+/).filter((w) => w.length > 2);
  const scored = all
    .map((c) => ({ c, hits: words.filter((w) => c.text.toLowerCase().includes(w)).length }))
    .filter((x) => !words.length || x.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 12)
    .map(({ c }) => ({ author: c.author, at: c.created, text: c.text.slice(0, 600), url: c.url }));
  return scored;
}

/** Post a question to the previous owner as a Jira comment that @mentions them. */
export async function askPreviousOwner(issueKey, question, { asUser = true, accountId = null } = {}) {
  const brief = await loadBrief(issueKey, { asUser });
  const target = accountId || (brief.handover && brief.handover.fromAccountId);
  if (!target) throw new Error('No previous owner found for this issue.');
  const body = {
    body: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'mention', attrs: { id: target } },
            { type: 'text', text: ' quick handover question (via Baton): ' },
            { type: 'text', text: question, marks: [{ type: 'strong' }] },
          ],
        },
      ],
    },
  };
  const res = await requester(asUser).requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Could not post the question (Jira ${res.status}).`);
  const created = await res.json();
  return { ok: true, commentId: created.id, url: `${await baseUrl()}/browse/${issueKey}?focusedCommentId=${created.id}` };
}

/** Post the handover summary comment for the new owner (used by the trigger). */
export async function postHandoverComment(issueKey, brief) {
  const line = (t, marks) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });
  const link = (t, href) => ({ type: 'text', text: t, marks: [{ type: 'link', attrs: { href } }] });
  const bullets = (items, fmt) =>
    items.length
      ? [{ type: 'bulletList', content: items.slice(0, 5).map((x) => ({ type: 'listItem', content: [{ type: 'paragraph', content: fmt(x) }] })) }]
      : [];
  const intro = [];
  if (brief.handover && brief.handover.toAccountId) intro.push({ type: 'mention', attrs: { id: brief.handover.toAccountId } });
  intro.push(line(` you now own this issue. Baton handover brief (health ${brief.health.score}/100, ${brief.health.grade}):`, null));
  const content = [{ type: 'paragraph', content: intro }];
  if (brief.decisions.length) {
    content.push({ type: 'paragraph', content: [line('Decisions', [{ type: 'strong' }])] });
    content.push(...bullets(brief.decisions, (d) => [line(d.text + ' '), link('(source)', d.url)]));
  }
  if (brief.openQuestions.length) {
    content.push({ type: 'paragraph', content: [line('Open questions', [{ type: 'strong' }])] });
    content.push(...bullets(brief.openQuestions, (q) => [line(`${q.text} (${q.author}) `), link('(source)', q.url)]));
  }
  if (brief.blockers.length) {
    content.push({ type: 'paragraph', content: [line('Blockers', [{ type: 'strong' }])] });
    content.push(...bullets(brief.blockers, (x) => [line(`${x.text} (${x.status}) `), link('(open)', x.url)]));
  }
  content.push({ type: 'paragraph', content: [line('Open the Baton panel on this issue for the full timeline, or ask the Baton agent in Rovo.')] });
  await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: { type: 'doc', version: 1, content } }),
  });
}
