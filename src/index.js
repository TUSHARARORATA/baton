// Baton entry points: issue panel resolver, reassignment trigger, Rovo actions.
import Resolver from '@forge/resolver';
import { kvs } from '@forge/kvs';
import { loadBrief, searchHistory, askPreviousOwner, postHandoverComment } from './jira';

const { briefToText } = require('./brief');

// ---------- Issue panel ----------
const resolver = new Resolver();

resolver.define('getBrief', async ({ context }) => {
  const issueKey = context.extension.issue.key;
  const brief = await loadBrief(issueKey, { asUser: true });
  const stored = (await kvs.get(`handovers:${issueKey}`)) || [];
  const history = stored.map((x) => ({ at: x.at, health: x.health }));
  return { brief, history };
});

resolver.define('askPreviousOwner', async ({ payload, context }) => {
  const issueKey = context.extension.issue.key;
  const question = String(payload.question || '').trim().slice(0, 500);
  if (!question) throw new Error('Type a question first.');
  return askPreviousOwner(issueKey, question, { asUser: true });
});

export const handler = resolver.getDefinitions();

// ---------- Trigger: the moment an issue changes hands ----------
export async function onAssigned(event) {
  const issueKey = event && event.issue && event.issue.key;
  if (!issueKey) return;
  const brief = await loadBrief(issueKey, { asUser: false });
  const h = brief.handover;
  if (!h || !h.toAccountId || h.fromAccountId === h.toAccountId) return;
  // Nothing to hand over yet: a fresh issue with no discussion gets no brief comment.
  if (brief.commentCount === 0) return;
  const key = `handovers:${issueKey}`;
  const history = (await kvs.get(key)) || [];
  // No names or account IDs are kept: who handed over to whom is already in Jira's own history.
  history.push({ at: h.at, health: brief.health.score });
  await kvs.set(key, history.slice(-20));
  await postHandoverComment(issueKey, brief);
}

// ---------- Rovo actions (reusable by any Rovo agent) ----------
function keyFrom(payload) {
  const k = String((payload && (payload.issueKey || payload.issue)) || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]+-\d+$/.test(k)) throw new Error('Please give a Jira issue key like PAY-42.');
  return k;
}

export async function getBriefAction(payload) {
  const brief = await loadBrief(keyFrom(payload), { asUser: true });
  return briefToText(brief);
}

export async function searchHistoryAction(payload) {
  const hits = await searchHistory(keyFrom(payload), payload.query, { asUser: true });
  if (!hits.length) return 'No comments matched. Say so plainly; do not guess.';
  return hits.map((h) => `- ${h.author} (${h.at.slice(0, 10)}): ${h.text.replace(/\s+/g, ' ')} [source: ${h.url}]`).join('\n');
}

export async function askOwnerAction(payload) {
  const res = await askPreviousOwner(keyFrom(payload), String(payload.question || '').slice(0, 500), { asUser: true });
  return `Posted the question on the issue: ${res.url}`;
}
