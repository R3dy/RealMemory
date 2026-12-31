import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import PageHero from '@/components/stage/PageHero';
import type { TreeData } from '@/components/stage/types';
import Section from '@/components/stage/Section';
import { Count, Gauge } from '@/components/viz/Gauge';
import { useUiStore } from '@/lib/ui-store';
import Icon from './Icon';
import { command, useStudio } from './api';
import { Badge, Button, ConfirmDialog, EmptyState, InlineStatus, inCode, Notice, Switch } from './kit';
import { NeedsService } from './NeedsService';
import type { LearnedLesson, LearningStatus } from './service-api';
import { ago } from './service-api';
import { fmtDate, fmtTime } from './systems';
import { useAction } from './use-action';

const PAGE = 20;

/** LEARNING: what the brain noticed by itself in agents' sessions, how well it does, and the switch for it. */
export default function Learning() {
  return (
    <NeedsService title="Learning" piece="tree">
      <LearningPage />
    </NeedsService>
  );
}

function LearningPage() {
  const r = useStudio<LearningStatus>('/api/service/learning', { pollMs: 5000 });
  const d = r.data;
  const lessons = useMemo(() => (d?.lessons ?? []).filter((l) => l.stage === 'confirmed').sort((a, b) => (b.lastSeen ?? '').localeCompare(a.lastSeen ?? '')), [d]);
  const [over, setOver] = useState<string | null>(null);
  // A fruit you tap opens its lesson below.
  const [picked, setPicked] = useState<string | null>(null);
  const data = useMemo<TreeData | undefined>(
    () =>
      d
        ? {
            leaves: d.sessions,
            fruits: lessons.map((l) => ({ id: l.id, size: l.times })),
            fallen: d.lessons.filter((l) => l.stage === 'quiet').map((l) => ({ id: l.id, size: l.times })),
            awake: d.enabled,
            at: over ?? picked,
          }
        : undefined,
    [d, lessons, over, picked],
  );
  const nameOf = (id: string) => {
    const text = d?.lessons.find((l) => l.id === id)?.text ?? '';
    return text.length > 90 ? `${text.slice(0, 90)}…` : text;
  };
  return (
    <>
      <PageHero
        title="Learning"
        figure={d ? <Count value={lessons.length} /> : ''}
        unit={d ? (lessons.length === 1 ? 'mistake it learned from' : 'mistakes it learned from') : ''}
        note={d ? (d.actionsKept ? `Noticed by itself in ${d.actionsKept.toLocaleString()} actions from ${d.sessions.toLocaleString()} ${d.sessions === 1 ? 'session' : 'sessions'}.` : 'It learns by itself from what goes wrong in your agents\' sessions.') : undefined}
        size="tall"
        piece="tree"
        data={data}
        label={d ? `A tree with ${d.sessions.toLocaleString()} leaves, one for each session it read, and ${lessons.length.toLocaleString()} fruits, one for each mistake it learned from.` : ''}
        nameOf={nameOf}
        onPick={setPicked}
      >
        {d && <SwitchRow d={d} refresh={r.refresh} />}
      </PageHero>
      <div className="pg">
        {r.error && <Notice tone="error" title="Couldn't load this">{r.error}</Notice>}
        {d?.error && <Notice tone="error" title="It could not read the sessions">{d.error}</Notice>}
        {d?.state === 'starting' && <Starting d={d} />}
        {d?.enabled && d.state === 'watching' && <Score d={d} />}
        {d?.enabled && <Lessons d={d} active={lessons} refresh={r.refresh} onPoint={setOver} picked={picked} />}
        {d && <Kept d={d} refresh={r.refresh} />}
      </div>
    </>
  );
}

function SwitchRow({ d, refresh }: { d: LearningStatus; refresh: () => void }) {
  const act = useAction();
  return (
    <div className="lr-switch">
      <Switch
        label="Learn from Claude Code sessions"
        checked={d.enabled}
        busy={act.busy}
        onChange={(v) => void act.run(() => command('service-settings', { patch: { learning: { readSessionLogs: v } } }), { success: v ? 'It is learning.' : 'It stopped reading. What it learned stays.' }).then(refresh)}
      />
      {act.state !== 'idle' && <InlineStatus state={act.state} text={act.message} />}
    </div>
  );
}

/** Reading the sessions for the first time. */
function Starting({ d }: { d: LearningStatus }) {
  const p = d.progress;
  return (
    <div className="lr-start" role="status">
      <Gauge size="lg" value={p?.of ? p.done / p.of : null} label={p?.step ?? 'Starting'} note={p?.of ? `${p.done.toLocaleString()} of ${p.of.toLocaleString()}` : undefined}>
        {p?.of ? <Count value={(p.done / p.of) * 100} suffix="%" /> : ''}
      </Gauge>
    </div>
  );
}

/** Each dial is a part of the one before it. */
function Score({ d }: { d: LearningStatus }) {
  const l = d.live;
  const judged = l.right + l.wrong;
  return (
    <Section title="How well it does" note={l.since ? `Since ${fmtTime(l.since)}, over ${l.actions.toLocaleString()} new ${l.actions === 1 ? 'action' : 'actions'}.` : undefined}>
      <div className="pg-gauges">
        <Gauge value={l.actions ? l.mistakes / l.actions : null} red label="failed" note={`Of ${l.actions.toLocaleString()} actions`}>
          <Count value={l.mistakes} />
        </Gauge>
        <Gauge value={l.mistakes ? l.repeats / l.mistakes : null} red label="made before" note={l.mistakes ? `Of ${l.mistakes} that failed, in another session` : 'No failures yet'}>
          <Count value={l.repeats} />
        </Gauge>
        <Gauge value={l.repeats ? l.caught / l.repeats : null} label="warning was ready" note={l.repeats ? `Of ${l.repeats} it had seen before` : 'Nothing repeated yet'}>
          <Count value={l.caught} />
        </Gauge>
        <Gauge value={judged ? l.right / judged : null} label="warnings right" note={judged ? `${l.right} of ${judged}` : 'None checked yet'}>
          {judged ? <Count value={(l.right / judged) * 100} suffix="%" /> : ''}
        </Gauge>
      </div>
    </Section>
  );
}

function Lessons({ d, active, refresh, onPoint, picked }: { d: LearningStatus; active: LearnedLesson[]; refresh: () => void; onPoint: (id: string | null) => void; picked: string | null }) {
  const [more, setShown] = useState(PAGE);
  const shown = Math.max(more, active.findIndex((l) => l.id === picked) + 1);
  const quiet = d.lessons.filter((l) => l.stage === 'quiet');
  if (!d.lessons.length) {
    if (d.state === 'starting') return null;
    return (
      <EmptyState icon="pulse" title="Nothing learned yet">
        It needs to see two sessions make the same mistake before it says anything.
      </EmptyState>
    );
  }
  return (
    <>
      <Section title="Lessons" count={active.length} note="Each mistake was made by at least two sessions. Agents see these when they call get_context or check_action.">
        <ul className="lr-list pg-enter">
          {active.slice(0, shown).map((l) => (
            <LessonRow key={l.id} l={l} refresh={refresh} onPoint={onPoint} picked={picked === l.id} />
          ))}
        </ul>
        {active.length > shown && (
          <button type="button" className="pg-link" onClick={() => setShown(shown + PAGE)}>
            Show {Math.min(PAGE, active.length - shown)} more
          </button>
        )}
      </Section>
      {quiet.length > 0 && (
        <Section title="Gone quiet" count={quiet.length} note="Their warnings were wrong too often. They come back only when they prove right again.">
          <ul className="lr-list is-quiet">
            {quiet.map((l) => (
              <LessonRow key={l.id} l={l} refresh={refresh} onPoint={onPoint} picked={picked === l.id} />
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

/** What it keeps on disk, and the way to delete it. */
function Kept({ d, refresh }: { d: LearningStatus; refresh: () => void }) {
  const erase = useAction();
  const [asking, setAsking] = useState(false);
  return (
    <Section
      title="What it keeps"
      note={
        <>
          The commands your agents ran and the errors they got, for up to 90 days, in a private folder on this computer. Secrets are masked first and nothing is sent anywhere. It reads the session logs Claude Code already writes to <code>{d.source}</code>. Every agent can use what it learns, but it reads no other agent's sessions yet.
        </>
      }
    >
      <div className="lr-kept">
        <p>
          <strong>
            <Count value={d.actionsKept} />
          </strong>{' '}
          actions from {d.sessions.toLocaleString()} {d.sessions === 1 ? 'session' : 'sessions'}
        </p>
        <Button variant="danger" icon="trash" onClick={() => setAsking(true)} disabled={!d.actionsKept}>
          Delete what it kept
        </Button>
        {erase.state !== 'idle' && <InlineStatus state={erase.state} text={erase.message} />}
      </div>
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
    </Section>
  );
}

/** One mark per warning that could be checked: steel when it was right, red when it was not. */
function Verdicts({ right, wrong }: { right: number; wrong: number }) {
  const all = right + wrong;
  const n = Math.min(60, all);
  const reds = all ? Math.min(wrong ? Math.max(1, Math.round((wrong / all) * n)) : 0, n) : 0;
  return (
    <span className="lr-marks" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i >= n - reds ? 'is-red' : undefined} style={{ animationDelay: `${i * 18}ms` }} />
      ))}
    </span>
  );
}

function LessonRow({ l, refresh, onPoint, picked }: { l: LearnedLesson; refresh: () => void; onPoint: (id: string | null) => void; picked: boolean }) {
  const act = useAction();
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState(false);
  const [was, setWas] = useState(false);
  if (picked !== was) {
    setWas(picked);
    if (picked) setOpen(true);
  }
  const row = useRef<HTMLLIElement>(null);
  const { reducedMotion } = useUiStore();
  useEffect(() => {
    if (picked) row.current?.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [picked, reducedMotion]);
  const judged = l.right + l.wrong;
  return (
    <li ref={row} className={open ? 'is-open' : undefined} onPointerEnter={(e) => e.pointerType === 'mouse' && onPoint(l.id)} onPointerLeave={() => onPoint(null)}>
      <button type="button" className="lr-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="lr-times">
          <Count value={l.times} />
          <small>{l.times === 1 ? 'time' : 'times'}</small>
        </span>
        <span className="lr-what">
          <span className="lr-text">{inCode(l.text)}</span>
          <small>
            {[l.project ? l.project.name : 'Every project', `${l.sessions} sessions`, l.lastSeen ? `last ${ago(l.lastSeen)}` : null].filter(Boolean).join(' · ')}
          </small>
          {judged > 0 && (
            <span className="lr-judged">
              <Verdicts right={l.right} wrong={l.wrong} />
              <small>
                Warnings right {l.right} of {judged} times
              </small>
            </span>
          )}
        </span>
        <Icon name="chevron" />
      </button>
      {open && (
        <div className="lr-more">
          {(l.explained || !l.memoryId) && (
            <div className="ui-row">
              {l.explained && <Badge tone="ok">Explained by an agent</Badge>}
              {!l.memoryId && l.stage === 'confirmed' && <Badge>{l.project && !l.project.id ? 'Not saved: this folder is not one of your projects' : 'Not saved as a memory'}</Badge>}
            </div>
          )}
          <ol className="lr-seen">
            {l.evidence.map((e, i) => (
              <li key={i}>
                <small title={fmtDate(e.at)}>
                  {fmtTime(e.at)} · {e.project}
                </small>
                <code>{e.command}</code>
                {e.error && <span>{e.error}</span>}
              </li>
            ))}
          </ol>
          {l.times > l.evidence.length && <p className="pg-dim">The latest {l.evidence.length} of {l.times}.</p>}
          <div className="ui-row">
            {l.memoryId && (
              <Link className="ui-btn ui-btn-secondary" to={`/memories/${l.memoryId}`}>
                Open its memory
              </Link>
            )}
            <Button onClick={() => setAsking(true)}>Forget this lesson</Button>
            {act.state !== 'idle' && <InlineStatus state={act.state} text={act.message} />}
          </div>
        </div>
      )}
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
    </li>
  );
}
