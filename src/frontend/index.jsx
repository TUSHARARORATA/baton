import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Link,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
  TextArea,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const card = xcss({ padding: 'space.150', borderRadius: 'border.radius', backgroundColor: 'color.background.neutral.subtle', borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width' });

const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');

function Section({ title, count, appearance = 'default', empty, children }) {
  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center">
          <Strong>{title}</Strong>
          <Lozenge appearance={count ? appearance : 'success'}>{String(count)}</Lozenge>
        </Inline>
        {count ? children : <Text>{empty}</Text>}
      </Stack>
    </Box>
  );
}

function Fact({ text, meta, url, linkText = 'source' }) {
  return (
    <Text>
      {text} {meta ? `(${meta}) ` : ''}
      <Link href={url} openNewTab>
        {linkText}
      </Link>
    </Text>
  );
}

const App = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [question, setQuestion] = useState('');
  const [asked, setAsked] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => {
    setError(null);
    invoke('getBrief').then(setData).catch((e) => setError(e.message || String(e)));
  };
  useEffect(load, []);

  const ask = async () => {
    setBusy(true);
    try {
      const res = await invoke('askPreviousOwner', { question });
      setAsked(res.url);
      setQuestion('');
    } catch (e) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <SectionMessage appearance="error" title="Baton could not load">{<Text>{error}</Text>}</SectionMessage>;
  if (!data) return <Spinner label="Building the handover brief" />;

  const { brief, history } = data;
  const h = brief.handover;
  const health = brief.health;
  const tone = health.score >= 85 ? 'success' : health.score >= 60 ? 'moved' : 'removed';

  return (
    <Stack space="space.200">
      <Stack space="space.050">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Heading as="h3">Handover health {health.score}/100</Heading>
          <Lozenge appearance={tone} isBold>{health.grade}</Lozenge>
        </Inline>
        <ProgressBar value={health.score / 100} appearance={health.score >= 85 ? 'success' : 'default'} ariaLabel={`Handover health ${health.score} out of 100`} />
        {h ? (
          <Text>
            Handed over from <Strong>{h.fromName}</Strong> to <Strong>{h.toName}</Strong> on {day(h.at)}. {brief.commentCount} comment{brief.commentCount === 1 ? "" : "s"}, {brief.people.length} {brief.people.length === 1 ? "person" : "people"} involved.
          </Text>
        ) : (
          <Text>No handover yet. Use this brief to prepare one: fix the items below before you reassign.</Text>
        )}
      </Stack>

      <Section title="Decisions made" count={brief.decisions.length} appearance="new" empty="No decisions written down yet.">
        {brief.decisions.map((d) => <Fact key={d.commentId + d.text} text={d.text} meta={`${d.author}, ${day(d.at)}`} url={d.url} />)}
      </Section>

      <Section title="Open questions" count={brief.openQuestions.length} appearance="moved" empty="No unanswered questions.">
        {brief.openQuestions.map((q) => <Fact key={q.commentId + q.text} text={q.text} meta={q.author} url={q.url} />)}
      </Section>

      {(brief.answeredQuestions || []).length > 0 && (
        <Section title="Questions already answered" count={brief.answeredQuestions.length} appearance="success" empty="">
          {brief.answeredQuestions.map((a) => <Fact key={a.questionUrl + a.question} text={`${a.question} → ${a.answer}`} meta="answered later" url={a.answerUrl} linkText="answer" />)}
        </Section>
      )}

      <Section title="Blockers" count={brief.blockers.length} appearance="removed" empty="Nothing is blocking this issue.">
        {brief.blockers.map((b) => <Fact key={b.url + b.text} text={b.text} meta={b.status} url={b.url} linkText="open" />)}
      </Section>

      <Section title="Related pages, PRs and issues" count={brief.related.length} appearance="default" empty="Nothing linked yet.">
        {brief.related.map((r) => <Fact key={r.url} text={r.text} meta={r.kind} url={r.url} linkText="open" />)}
      </Section>

      {brief.timeline.length ? (
        <Section title="What happened" count={brief.timeline.length} appearance="default" empty="">
          {brief.timeline.slice(-6).map((t, i) => (
            <Text key={i}>
              {day(t.at)}: {t.who} changed {t.field} {t.from} → {t.to}
            </Text>
          ))}
        </Section>
      ) : null}

      {health.reasons.length ? (
        <SectionMessage appearance="warning" title="Fix before handing over">
          <Stack space="space.050">
            {health.reasons.map((r) => (
              <Text key={r.key}>
                {r.fix} (−{r.penalty})
              </Text>
            ))}
          </Stack>
        </SectionMessage>
      ) : null}

      {h && h.fromAccountId ? (
        <Box xcss={card}>
          <Stack space="space.100">
            <Strong>Ask {h.fromName}</Strong>
            <TextArea placeholder={`What do you need from ${h.fromName}?`} value={question} onChange={(e) => setQuestion(e.target.value)} />
            <Inline space="space.100" alignBlock="center">
              <Button appearance="primary" isDisabled={!question.trim() || busy} onClick={ask}>
                {busy ? 'Posting…' : 'Post question'}
              </Button>
              {asked ? (
                <Link href={asked} openNewTab>
                  Question posted
                </Link>
              ) : null}
            </Inline>
          </Stack>
        </Box>
      ) : null}

      {history.length ? <Text>Past handovers on this issue: {history.map((x) => `${day(x.at)} ${x.from}→${x.to} (${x.health})`).join(' · ')}</Text> : null}
      <Inline space="space.100">
        <Button appearance="subtle" onClick={load}>
          Refresh
        </Button>
        <Text>Every fact links to where it came from. Ask the Baton agent in Rovo for more.</Text>
      </Inline>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
