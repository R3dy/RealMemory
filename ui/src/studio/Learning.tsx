import { useState } from 'react';
import { Link } from 'react-router';
import { command, useStudio } from './api';
import { Badge, Button, Card, ConfirmDialog, Details, EmptyState, InlineStatus, NeedsService, Notice, PageHeader, Skeleton, Switch } from './kit';
import type { LearnedLesson, LearningStatus } from './service-api';
import { ago } from './service-api';
import { fmtDate, fmtTime } from './systems';
import { useAction } from './use-action';

const PAGE = 20;

/** LEARNING: what the brain noticed by itself in agents' sessions, how well it does, and the switch for it. */
export default function Learning() {
  return (
    <NeedsService title="Learning">
      <LearningPage />
    </NeedsService>
  );
}

function LearningPage() {
  const r = useStudio<LearningStatus>('/api/service/learning', { pollMs: 5000 });
  const d = r.data;
  return (
    <div className="ui-page">
      <PageHeader title="Learning" lede="Mistakes RealMemory noticed by itself in your agents' sessions, and what it learned from them. No agent has to report anything." />
      <div className="ui-stack">
        {r.error && <Notice tone="error" title="Couldn't load this">{r.error}</Notice>}
        {!d && !r.error && <Card><Skeleton lines={4} /></Card>}
        {d && (
          <>
            <SourceCard d={d} refresh={r.refresh} />
            {d.enabled && d.state === 'watching' && <ScoreCard d={d} />}
            {d.enabled && <Lessons d={d} refresh={r.refresh} />}
          </>
        )}
      </div>
    </div>
  );
}

function SourceCard({ d, refresh }: { d: LearningStatus; refresh: () => void }) {
  const act = useAction();
  const erase = useAction();
  const [asking, setAsking] = useState(false);
  const p = d.progress;
  return (
    <Card>
      <Switch
        label="Learn from Claude Code sessions"
        description="Reads the session logs Claude Code already keeps on this computer. Secrets are masked before anything is saved, and nothing is sent anywhere. Other agents can use what it learns, but it does not read their sessions yet."
        checked={d.enabled}
        busy={act.busy}
        onChange={(v) => void act.run(() => command('service-settings', { patch: { learning: { readSessionLogs: v } } }), { success: v ? 'It is learning.' : 'It stopped reading. What it learned stays.' }).then(refresh)}
      />
      {act.state !== 'idle' && <InlineStatus state={act.state} text={act.message} />}
      {d.error && <Notice tone="error" title="It could not read the sessions">{d.error}</Notice>}
      {d.state === 'starting' && (
        <p className="ui-small ui-muted" role="status">
          {p ? `${p.step}: ${p.done.toLocaleString()}${p.of ? ` of ${p.of.toLocaleString()}` : ''}` : 'Starting'}…
        </p>
      )}
      <Details summary="What it keeps" plain>
        <p className="ui-small ui-muted">
          The commands your agents ran, with secrets masked, and the errors they got: {d.actionsKept.toLocaleString()} actions from {d.sessions.toLocaleString()} {d.sessions === 1 ? 'session' : 'sessions'}, for up to 90 days. They are in a private folder on this computer, apart from your memories. Logs are read from <code>{d.source}</code>.
        </p>
        <div className="ui-row">
          <Button size="sm" variant="danger" icon="trash" onClick={() => setAsking(true)} disabled={!d.actionsKept}>Delete what it kept</Button>
          {erase.state !== 'idle' && <InlineStatus state={erase.state} text={erase.message} />}
        </div>
      </Details>
      <ConfirmDialog
        open={asking}
        danger
        busy={erase.busy}
        title="Delete what it kept?"
        confirmLabel="Delete"
        onCancel={() => setAsking(false)}
        onConfirm={() => void erase.run(() => command('service-learning-erase', {}), { success: 'Deleted.' }).then(() => { setAsking(false); refresh(); })}
      >
        <p>This deletes every command and error the brain kept. It starts again from the next session. Lessons already saved as memories stay, and you can archive them one by one.</p>
      </ConfirmDialog>
    </Card>
  );
}

function ScoreCard({ d }: { d: LearningStatus }) {
  const l = d.live;
  const judged = l.right + l.wrong;
  return (
    <Card
      title="How well it does"
      description={l.since ? `Counted since ${fmtTime(l.since)}, over ${l.actions.toLocaleString()} new ${l.actions === 1 ? 'action' : 'actions'}. Agents see a warning when they call get_context or check_action.` : undefined}
    >
      <div className="ui-stats">
        <div><span>Failed commands</span><strong>{l.mistakes.toLocaleString()}</strong></div>
        <div><span>Made before by another session</span><strong>{l.repeats.toLocaleString()}</strong></div>
        <div><span>Had the right warning ready</span><strong>{l.repeats ? `${l.caught} of ${l.repeats}` : '0'}</strong></div>
        <div><span>Warnings that were right</span><strong>{judged ? `${l.right} of ${judged}` : 'None yet'}</strong></div>
      </div>
    </Card>
  );
}

function Lessons({ d, refresh }: { d: LearningStatus; refresh: () => void }) {
  const [shown, setShown] = useState(PAGE);
  const active = d.lessons.filter((l) => l.stage === 'confirmed').sort((a, b) => (b.lastSeen ?? '').localeCompare(a.lastSeen ?? ''));
  const quiet = d.lessons.filter((l) => l.stage === 'quiet');
  if (!d.lessons.length) {
    if (d.state === 'starting') return null;
    return (
      <Card>
        <EmptyState icon="pulse" title="Nothing learned yet">It needs to see two sessions make the same mistake before it says anything.</EmptyState>
      </Card>
    );
  }
  return (
    <>
      <Card title={`Lessons (${active.length})`} description="Each was made by at least two sessions. An agent sees them when it calls get_context or check_action.">
        <ul className="ui-list">
          {active.slice(0, shown).map((l) => <LessonRow key={l.id} l={l} refresh={refresh} />)}
        </ul>
        {active.length > shown && <Button block onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, active.length - shown)} more</Button>}
      </Card>
      {quiet.length > 0 && (
        <Card title={`Gone quiet (${quiet.length})`} description="Their warnings were wrong too often. They come back only when they prove right again.">
          <ul className="ui-list">{quiet.map((l) => <LessonRow key={l.id} l={l} refresh={refresh} />)}</ul>
        </Card>
      )}
    </>
  );
}

function LessonRow({ l, refresh }: { l: LearnedLesson; refresh: () => void }) {
  const act = useAction();
  const [asking, setAsking] = useState(false);
  const judged = l.right + l.wrong;
  return (
    <li>
      <div className="ui-stack-sm" style={{ flex: 1 }}>
        <p style={{ overflowWrap: 'anywhere' }}>{inCode(l.text)}</p>
        <p className="ui-small ui-muted">
          {[
            l.project ? l.project.name : 'Every project',
            `${l.times} times in ${l.sessions} sessions`,
            judged ? `warnings right ${l.right} of ${judged} times` : null,
            l.lastSeen ? `last ${ago(l.lastSeen)}` : null,
          ].filter(Boolean).join(' · ')}
        </p>
        {(l.explained || !l.memoryId) && (
          <div className="ui-row">
            {l.explained && <Badge tone="ok">Explained by an agent</Badge>}
            {!l.memoryId && l.stage === 'confirmed' && <Badge>{l.project && !l.project.id ? 'Not saved: this folder is not one of your projects' : 'Not saved as a memory'}</Badge>}
          </div>
        )}
        <Details summary="Where it learned this" plain>
          <ul className="ui-list">
            {l.evidence.map((e, i) => (
              <li key={i}>
                <div className="ui-stack-sm" style={{ minWidth: 0 }}>
                  <span className="ui-small ui-muted" title={fmtDate(e.at)}>{fmtTime(e.at)} · {e.project}</span>
                  <code style={{ overflowWrap: 'anywhere' }}>{e.command}</code>
                  {e.error && <span className="ui-small ui-muted" style={{ overflowWrap: 'anywhere' }}>{e.error}</span>}
                </div>
              </li>
            ))}
          </ul>
          {l.times > l.evidence.length && <p className="ui-small ui-muted">The latest {l.evidence.length} of {l.times}.</p>}
        </Details>
        <div className="ui-row">
          {l.memoryId && <Link className="ui-small" to={`/memories/${l.memoryId}`}>Open its memory</Link>}
          <Button size="sm" onClick={() => setAsking(true)}>Forget</Button>
          {act.state !== 'idle' && <InlineStatus state={act.state} text={act.message} />}
        </div>
        <ConfirmDialog
          open={asking}
          danger
          busy={act.busy}
          title="Forget this lesson?"
          confirmLabel="Forget"
          onCancel={() => setAsking(false)}
          onConfirm={() => void act.run(() => command('service-learning-forget', { id: l.id, text: l.text }), { success: 'Forgotten.' }).then(() => { setAsking(false); refresh(); })}
        >
          <p style={{ overflowWrap: 'anywhere' }}>{inCode(l.text)}</p>
          <p>It stops warning about this, and these failures never bring it back.{l.memoryId ? ' The memory it made is archived.' : ''}</p>
        </ConfirmDialog>
      </div>
    </li>
  );
}

/** Lessons quote commands in backticks. */
function inCode(text: string) {
  return text.split(/`([^`]+)`/).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));
}
