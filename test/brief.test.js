const test = require('node:test');
const assert = require('node:assert');
const b = require('../src/brief');

const BASE = 'https://demo.atlassian.net';
const adf = (text) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const comment = (id, who, acct, created, text) => ({ id, author: { displayName: who, accountId: acct }, created, body: adf(text) });

const issue = {
  key: 'PAY-42',
  fields: {
    summary: 'Retry failed card payments',
    status: { name: 'In Progress' },
    assignee: { displayName: 'Ravi' },
    description: adf('Retry failed payments up to 3 times. Acceptance criteria: [ ] retries logged [ ] no double charge. Context in the design page linked below.'),
    issuelinks: [
      { type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'PAY-7', fields: { summary: 'Idempotency keys', status: { name: 'In Review', statusCategory: { key: 'indeterminate' } } } } },
      { type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'PAY-3', fields: { summary: 'Old done blocker', status: { name: 'Done', statusCategory: { key: 'done' } } } } },
      { type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, outwardIssue: { key: 'PAY-9', fields: { summary: 'Dunning emails' } } },
    ],
  },
  changelog: {
    histories: [
      { created: '2026-12-01T10:00:00.000+0000', author: { displayName: 'Asha' }, items: [{ field: 'status', fromString: 'To Do', toString: 'In Progress' }] },
      { created: '2026-12-20T09:00:00.000+0000', author: { displayName: 'Lead' }, items: [{ field: 'assignee', fromString: 'Asha', from: 'acc-asha', toString: 'Ravi', to: 'acc-ravi' }] },
      { created: '2026-12-02T10:00:00.000+0000', author: { displayName: 'Asha' }, items: [{ field: 'labels', fromString: '', toString: 'x' }] },
    ],
  },
};

const comments = [
  comment('101', 'Asha', 'acc-asha', '2026-12-02T10:00:00.000+0000', 'Should we use exponential backoff or fixed delay?'),
  comment('102', 'Mei', 'acc-mei', '2026-12-03T10:00:00.000+0000', 'Exponential. Decision: we will go with exponential backoff capped at 3 tries.'),
  comment('103', 'Asha', 'acc-asha', '2026-12-05T10:00:00.000+0000', 'Blocked by PAY-7 until idempotency keys land. Who owns the alert threshold?'),
];
const remote = [
  { object: { url: 'https://demo.atlassian.net/wiki/spaces/PAY/pages/1/Retry+design', title: 'Retry design' } },
  { object: { url: 'https://bitbucket.org/acme/pay/pull-requests/12', title: 'PR 12: retry worker' } },
];

test('adfToText flattens paragraphs, mentions and breaks', () => {
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi ' }, { type: 'mention', attrs: { text: '@Ravi' } }, { type: 'hardBreak' }, { type: 'text', text: 'ok' }] }] };
  assert.strictEqual(b.adfToText(doc), 'Hi @Ravi\nok\n');
});

test('decisions keep the source comment link and skip questions', () => {
  const d = b.findDecisions(b.normaliseComments(comments, BASE, 'PAY-42'));
  assert.strictEqual(d.length, 1);
  assert.match(d[0].text, /exponential backoff/);
  assert.strictEqual(d[0].url, `${BASE}/browse/PAY-42?focusedCommentId=102`);
  assert.strictEqual(d[0].author, 'Mei');
});

test('a question answered by someone else is closed; an unanswered one stays open', () => {
  const q = b.findOpenQuestions(b.normaliseComments(comments, BASE, 'PAY-42'));
  assert.deepStrictEqual(q.map((x) => x.commentId), ['103']);
  assert.match(q[0].text, /alert threshold/);
});

test('a reply from the same author does not close their own question', () => {
  const cs = b.normaliseComments([
    comment('1', 'A', 'a', '2026-01-01T00:00:00Z', 'Is the API stable?'),
    comment('2', 'A', 'a', '2026-01-02T00:00:00Z', 'Still waiting.'),
  ], BASE, 'X-1');
  assert.strictEqual(b.findOpenQuestions(cs).length, 2 - 1); // only the first comment has a "?"
});

test('lastHandover picks the latest assignee change', () => {
  const h = b.lastHandover(issue.changelog);
  assert.strictEqual(h.fromName, 'Asha');
  assert.strictEqual(h.toName, 'Ravi');
  assert.strictEqual(h.fromAccountId, 'acc-asha');
});

test('timeline keeps only meaningful fields, oldest first', () => {
  const t = b.buildTimeline(issue.changelog, `${BASE}/browse/PAY-42`);
  assert.deepStrictEqual(t.map((x) => x.field), ['status', 'assignee']);
});

test('blockers: unresolved blocking links plus the latest blocked comment; done blockers ignored', () => {
  const bl = b.findBlockers(issue.fields.issuelinks, b.normaliseComments(comments, BASE, 'PAY-42'), BASE);
  assert.deepStrictEqual(bl.map((x) => x.source), ['link', 'comment']);
  assert.match(bl[0].text, /PAY-7/);
  assert.ok(!bl.some((x) => /PAY-3/.test(x.text)));
});

test('related work classifies Confluence pages and PRs', () => {
  const r = b.findRelated(issue.fields.issuelinks, remote, BASE);
  const kinds = r.map((x) => x.kind).sort();
  assert.ok(kinds.includes('page') && kinds.includes('pr'));
});

test('health score is explainable and penalises open questions and blockers', () => {
  const brief = b.buildBrief({ issue, comments, remoteLinks: remote, baseUrl: BASE });
  const keys = brief.health.reasons.map((r) => r.key).sort();
  assert.deepStrictEqual(keys, ['blockers', 'questions']);
  assert.strictEqual(brief.health.score, 100 - 10 - 10);
  assert.strictEqual(brief.health.grade, 'Mostly ready');
});

test('empty description and no acceptance criteria are flagged', () => {
  const keys = b.descriptionChecks('').map((c) => c.key);
  assert.deepStrictEqual(keys, ['description', 'acceptance']);
});

test('brief text cites a source for every decision and question', () => {
  const text = b.briefToText(b.buildBrief({ issue, comments, remoteLinks: remote, baseUrl: BASE }));
  assert.match(text, /focusedCommentId=102/);
  assert.match(text, /focusedCommentId=103/);
  assert.match(text, /Last handover: Asha → Ravi/);
});

test('a question answered by a later decision is not open, and is listed as answered', () => {
  const { findOpenQuestions, findAnsweredQuestions } = require('../src/brief');
  const c = (id, text) => ({ id, author: 'A', accountId: 'a', created: '2026-12-0' + id + 'T00:00:00Z', text, url: 'u' + id });
  const comments = [
    c(1, 'Should we retry with a fixed 5-minute delay or exponential backoff?'),
    c(2, 'Decision: we will use exponential backoff for retry, not a fixed delay.'),
    c(3, 'Who owns the alert threshold for the failure rate?'),
  ];
  const open = findOpenQuestions(comments);
  assert.equal(open.length, 1);
  assert.match(open[0].text, /alert threshold/);
  const answered = findAnsweredQuestions(comments);
  assert.equal(answered.length, 1);
  assert.equal(answered[0].answerUrl, 'u2');
});

test('app comments (like Baton\'s own brief) are ignored', () => {
  const { normaliseComments } = require('../src/brief');
  const raw = [
    { id: 1, author: { displayName: 'Ana', accountId: 'a', accountType: 'atlassian' }, created: '2026-12-01T00:00:00Z', body: 'Decision: use backoff.' },
    { id: 2, author: { displayName: 'baton', accountId: 'b', accountType: 'app' }, created: '2026-12-02T00:00:00Z', body: 'Decision: use backoff.' },
    { id: 3, author: { displayName: 'Bot', accountId: 'c' }, created: '2026-12-03T00:00:00Z', body: '@Ana you now own this issue. Baton handover brief (health 80/100, Mostly ready):' },
  ];
  const out = normaliseComments(raw, 'https://x', 'PAY-2');
  assert.equal(out.length, 1);
  assert.equal(out[0].author, 'Ana');
});
