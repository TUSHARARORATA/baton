// Baton rules engine: turns raw Jira issue data into a sourced handover brief.
// Pure functions only (no network), so every rule is unit-tested.
// Principle: every fact in the brief links back to the comment or change it came from.

const DECISION_PATTERNS = [
  /\bdecided\b/i,
  /\bdecision\s*:/i,
  /\bwe(?:'ll| will) go with\b/i,
  /\bgoing with\b/i,
  /\blet'?s go with\b/i,
  /\bagreed\b/i,
  /\bapproved\b/i,
  /\brejected\b/i,
  /\bwe won'?t\b/i,
  /\bwill not\b/i,
  /\binstead of\b/i,
  /\bsettled on\b/i,
  /\bfinal (?:call|answer|approach)\b/i,
];

const BLOCKER_PATTERNS = [/\bblocked (?:by|on)\b/i, /\bwaiting (?:on|for)\b/i, /\bdepends on\b/i];

/** Flatten Atlassian Document Format (ADF) into plain text. Mentions become "@Name". */
function adfToText(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(adfToText).join('');
  switch (node.type) {
    case 'text':
      return node.text || '';
    case 'mention':
      return (node.attrs && node.attrs.text) || '@someone';
    case 'emoji':
      return (node.attrs && node.attrs.text) || '';
    case 'hardBreak':
      return '\n';
    case 'inlineCard':
    case 'blockCard':
      return (node.attrs && node.attrs.url) || '';
    default: {
      const inner = adfToText(node.content || []);
      const block = ['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote', 'tableRow'];
      return block.includes(node.type) ? inner + '\n' : inner;
    }
  }
}

/** Split text into sentences, keeping the closing punctuation. */
function sentences(text) {
  return (text || '')
    .split(/\n+/)
    .flatMap((line) => line.match(/[^.!?]+[.!?]*/g) || [])
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
}

function clip(s, n = 220) {
  const t = (s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

function commentUrl(baseUrl, issueKey, commentId) {
  return `${baseUrl}/browse/${issueKey}?focusedCommentId=${commentId}`;
}

/** Normalise Jira comments into {id, author, accountId, created, text, url}. Oldest first. */
function normaliseComments(rawComments, baseUrl, issueKey) {
  return (rawComments || [])
    // Skip comments written by apps and bots (including Baton's own handover comments),
    // so a brief never quotes itself.
    .filter((c) => !(c.author && c.author.accountType === 'app'))
    .filter((c) => !/Baton handover brief \(health/.test(typeof c.body === 'string' ? c.body : adfToText(c.body)))
    .map((c) => ({
      id: String(c.id),
      author: (c.author && c.author.displayName) || 'Unknown',
      accountId: (c.author && c.author.accountId) || null,
      created: c.created,
      text: typeof c.body === 'string' ? c.body : adfToText(c.body),
      url: commentUrl(baseUrl, issueKey, c.id),
    }))
    .sort((a, b) => new Date(a.created) - new Date(b.created));
}

/** Decisions: sentences that match a decision phrase. Each keeps its source link. */
function findDecisions(comments) {
  const out = [];
  for (const c of comments) {
    for (const s of sentences(c.text)) {
      if (s.endsWith('?')) continue; // a question is not a decision
      if (DECISION_PATTERNS.some((re) => re.test(s))) {
        out.push({ text: clip(s), author: c.author, at: c.created, url: c.url, commentId: c.id });
      }
    }
  }
  return out;
}

/**
 * Open questions: a sentence ending in "?" is open when nobody other than its
 * author commented afterwards. If the question @mentions someone, it is open
 * until that person (or anyone else, if we can't resolve the mention) replies.
 */
const STOP = new Set('should would could there their about which what when where with from that this have will your them then than into more most also just only over very does done were been being they or and the for are not but our you who how why'.split(' '));
function keywords(s) {
  return new Set((s.toLowerCase().match(/[a-z0-9%]+/g) || []).filter((w) => w.length > 3 && !STOP.has(w)));
}

/** Group adjacent question sentences in one comment ("Who owns X? Ops or us? 5% or 10%?") into one question. */
function questionsIn(text) {
  const out = [];
  let run = [];
  for (const s of sentences(text)) {
    if (s.endsWith('?')) run.push(s);
    else if (run.length) {
      out.push(run.join(' '));
      run = [];
    }
  }
  if (run.length) out.push(run.join(' '));
  return out;
}

/**
 * Open questions. A question is ANSWERED when either:
 *  - someone other than its author commented afterwards, or
 *  - a later decision sentence covers it (shares at least 2 key words), e.g.
 *    "fixed delay or exponential backoff?" is answered by "Decision: exponential backoff…".
 * Answered-by-decision questions keep a link to the answer.
 */
function findOpenQuestions(comments) {
  const open = [];
  comments.forEach((c, i) => {
    const later = comments.slice(i + 1);
    const otherReplied = later.some((l) => l.accountId !== c.accountId || (l.accountId == null && l.author !== c.author));
    if (otherReplied) return;
    const laterDecisions = findDecisions(later);
    for (const q of questionsIn(c.text)) {
      const qk = keywords(q);
      const covered = laterDecisions.some((d) => [...keywords(d.text)].filter((w) => qk.has(w)).length >= 2);
      if (!covered) open.push({ text: clip(q), author: c.author, accountId: c.accountId, at: c.created, url: c.url, commentId: c.id });
    }
  });
  return open;
}

/** Questions that a later decision answered, with links to both (shown as "answered"). */
function findAnsweredQuestions(comments) {
  const out = [];
  comments.forEach((c, i) => {
    const laterDecisions = findDecisions(comments.slice(i + 1));
    for (const q of questionsIn(c.text)) {
      const qk = keywords(q);
      const d = laterDecisions.find((x) => [...keywords(x.text)].filter((w) => qk.has(w)).length >= 2);
      if (d) out.push({ question: clip(q, 160), questionUrl: c.url, answer: d.text, answerUrl: d.url });
    }
  });
  return out;
}

/** Timeline of meaningful changes from the Jira changelog. */
function buildTimeline(changelog, issueUrl) {
  const fields = new Set(['status', 'assignee', 'resolution', 'priority', 'Sprint', 'Fix Version']);
  const out = [];
  for (const h of (changelog && changelog.histories) || []) {
    for (const item of h.items || []) {
      if (!fields.has(item.field)) continue;
      out.push({
        at: h.created,
        who: (h.author && h.author.displayName) || 'Someone',
        field: item.field,
        from: item.fromString || '—',
        to: item.toString || '—',
        url: issueUrl + '?page=com.atlassian.jira.plugin.system.issuetabpanels:changehistory-tabpanel',
      });
    }
  }
  return out.sort((a, b) => new Date(a.at) - new Date(b.at));
}

/** The most recent hand-over (assignee change) found in the changelog, or null. */
function lastHandover(changelog) {
  let last = null;
  for (const h of (changelog && changelog.histories) || []) {
    for (const item of h.items || []) {
      if (item.field !== 'assignee') continue;
      if (!last || new Date(h.created) > new Date(last.at)) {
        last = {
          at: h.created,
          by: (h.author && h.author.displayName) || 'Someone',
          fromName: item.fromString || 'Unassigned',
          fromAccountId: item.from || null,
          toName: item.toString || 'Unassigned',
          toAccountId: item.to || null,
        };
      }
    }
  }
  return last;
}

/** Blockers: unresolved "is blocked by" links, plus comments that say blocked/waiting. */
function findBlockers(issueLinks, comments, baseUrl) {
  const out = [];
  for (const l of issueLinks || []) {
    const inward = l.type && /block/i.test(l.type.name || '') && l.inwardIssue;
    if (!inward) continue;
    const other = l.inwardIssue;
    const done = other.fields && other.fields.status && other.fields.status.statusCategory &&
      other.fields.status.statusCategory.key === 'done';
    if (!done) {
      out.push({
        text: `${other.key}: ${clip((other.fields && other.fields.summary) || '', 120)}`,
        status: (other.fields && other.fields.status && other.fields.status.name) || 'Open',
        url: `${baseUrl}/browse/${other.key}`,
        source: 'link',
      });
    }
  }
  // Only the latest blocker-like comment, to avoid repeating stale chatter.
  const recent = [...comments].reverse().find((c) => BLOCKER_PATTERNS.some((re) => re.test(c.text)));
  if (recent) {
    const s = sentences(recent.text).find((x) => BLOCKER_PATTERNS.some((re) => re.test(x)));
    out.push({ text: clip(s || recent.text, 160), status: 'Mentioned', url: recent.url, source: 'comment', author: recent.author });
  }
  return out;
}

/** Related work: issue links (non-blocking) and remote links (Confluence pages, PRs, docs). */
function findRelated(issueLinks, remoteLinks, baseUrl) {
  const out = [];
  for (const l of issueLinks || []) {
    const other = l.outwardIssue || l.inwardIssue;
    if (!other) continue;
    const label = l.outwardIssue ? (l.type && l.type.outward) : (l.type && l.type.inward);
    out.push({ kind: 'issue', text: `${label || 'relates to'} ${other.key}: ${clip((other.fields && other.fields.summary) || '', 100)}`, url: `${baseUrl}/browse/${other.key}` });
  }
  for (const r of remoteLinks || []) {
    const o = r.object || {};
    if (!o.url) continue;
    const kind = /confluence|wiki/i.test(o.url) ? 'page' : /pull|merge_requests|\/pr\//i.test(o.url) ? 'pr' : 'link';
    out.push({ kind, text: clip(o.title || o.url, 120), url: o.url });
  }
  return out;
}

/** Description checks the outgoing owner can fix before handing over. */
function descriptionChecks(descriptionText) {
  const text = (descriptionText || '').trim();
  const checks = [];
  if (text.length < 50) checks.push({ key: 'description', penalty: 15, fix: 'Add a description (what and why) of at least a few lines.' });
  const hasAC = /acceptance criteria|\bAC\b|definition of done|\[ \]|\[x\]|given .* when .* then/i.test(text);
  if (!hasAC) checks.push({ key: 'acceptance', penalty: 10, fix: 'Add acceptance criteria so the next owner knows when it is done.' });
  return checks;
}

/**
 * Handover health (0-100): how ready this issue is to change hands.
 * Fixed, explainable penalties, so the score is never a black box.
 */
function healthScore({ openQuestions, decisions, blockers, related, comments, descriptionText }) {
  const reasons = [];
  let score = 100;
  const add = (penalty, fix, key) => {
    score -= penalty;
    reasons.push({ key, penalty, fix });
  };
  descriptionChecks(descriptionText).forEach((c) => add(c.penalty, c.fix, c.key));
  if (openQuestions.length) add(Math.min(30, openQuestions.length * 10), `Answer or close ${openQuestions.length} open question(s).`, 'questions');
  if (comments.length >= 3 && decisions.length === 0) add(10, 'Write down the key decision (e.g. "Decision: we will …") so it is not lost.', 'decisions');
  const linkBlockers = blockers.filter((b) => b.source === 'link');
  if (linkBlockers.length) add(Math.min(20, linkBlockers.length * 10), `Note the plan for ${linkBlockers.length} unresolved blocker(s).`, 'blockers');
  if (related.length === 0) add(5, 'Link the design page, PR or related issues.', 'links');
  score = Math.max(0, score);
  const grade = score >= 85 ? 'Ready to hand over' : score >= 60 ? 'Mostly ready' : 'Needs work before handover';
  return { score, grade, reasons };
}

/**
 * Build the full brief.
 * @param {object} p { issue, comments (raw), remoteLinks, baseUrl }
 *   issue must include fields.summary/status/assignee/description/issuelinks and changelog.histories.
 */
function buildBrief({ issue, comments: rawComments, remoteLinks, baseUrl }) {
  const key = issue.key;
  const f = issue.fields || {};
  const issueUrl = `${baseUrl}/browse/${key}`;
  const comments = normaliseComments(rawComments, baseUrl, key);
  const descriptionText = typeof f.description === 'string' ? f.description : adfToText(f.description);
  const decisions = findDecisions(comments);
  const openQuestions = findOpenQuestions(comments);
  const answeredQuestions = findAnsweredQuestions(comments);
  const timeline = buildTimeline(issue.changelog, issueUrl);
  const handover = lastHandover(issue.changelog);
  const blockers = findBlockers(f.issuelinks, comments, baseUrl);
  const related = findRelated(f.issuelinks, remoteLinks, baseUrl);
  const health = healthScore({ openQuestions, decisions, blockers, related, comments, descriptionText });
  const people = [...new Set(comments.map((c) => c.author))];
  const lastActivity = comments.length ? comments[comments.length - 1] : null;
  return {
    key,
    url: issueUrl,
    summary: f.summary || '',
    status: (f.status && f.status.name) || '',
    assignee: (f.assignee && f.assignee.displayName) || 'Unassigned',
    handover,
    timeline,
    decisions,
    openQuestions,
    answeredQuestions,
    blockers,
    related,
    health,
    people,
    commentCount: comments.length,
    lastActivity: lastActivity ? { author: lastActivity.author, at: lastActivity.created, url: lastActivity.url, text: clip(lastActivity.text, 160) } : null,
  };
}

/** Plain-text version of the brief for Rovo actions and comments. Every fact keeps its link. */
function briefToText(b) {
  const lines = [];
  lines.push(`Handover brief for ${b.key}: ${b.summary} (status: ${b.status}, assignee: ${b.assignee})`);
  if (b.handover) lines.push(`Last handover: ${b.handover.fromName} → ${b.handover.toName} on ${b.handover.at.slice(0, 10)}`);
  lines.push(`Handover health: ${b.health.score}/100 (${b.health.grade})`);
  const section = (title, items, fmt) => {
    lines.push(`\n${title} (${items.length})`);
    if (!items.length) lines.push('- none found');
    items.forEach((x) => lines.push('- ' + fmt(x)));
  };
  section('Decisions', b.decisions, (d) => `${d.text} (by ${d.author}, ${d.at.slice(0, 10)}) [source: ${d.url}]`);
  section('Open questions', b.openQuestions, (q) => `${q.text} (asked by ${q.author}) [source: ${q.url}]`);
  section('Questions already answered', b.answeredQuestions || [], (a) => `${a.question} → ${a.answer} [answer: ${a.answerUrl}]`);
  section('Blockers', b.blockers, (x) => `${x.text} (${x.status}) [source: ${x.url}]`);
  section('Related work', b.related, (r) => `${r.text} [${r.url}]`);
  section('Recent changes', b.timeline.slice(-8), (t) => `${t.at.slice(0, 10)} ${t.who} changed ${t.field}: ${t.from} → ${t.to}`);
  if (b.health.reasons.length) section('Fix before handing over', b.health.reasons, (r) => `${r.fix} (−${r.penalty})`);
  return lines.join('\n');
}

module.exports = {
  adfToText,
  sentences,
  normaliseComments,
  findDecisions,
  findOpenQuestions,
  findAnsweredQuestions,
  buildTimeline,
  lastHandover,
  findBlockers,
  findRelated,
  descriptionChecks,
  healthScore,
  buildBrief,
  briefToText,
};
