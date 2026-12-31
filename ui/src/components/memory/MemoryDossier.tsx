import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { getRelationships, type Memory } from '@/lib/data';
import { EDGE_LABEL, TYPE_LABEL, formatDate, relativeTime } from '@/lib/memory-model';
import { projectLabel, reachOf } from '@/lib/projects';
import { inCode } from '@/studio/kit';
import { MemoryFade, MemoryGauges, MemoryNeuron } from './MemoryFace';
import { TypeTag } from './parts';

/**
 * Everything RealMemory knows about one memory: what it says, how strong it
 * is, what it links to, how it fades and where it came from.
 */
export default function MemoryDossier({
  memory: m,
  onOpenMemory,
  lead = 'cell',
  foldDetails = false,
}: {
  memory: Memory;
  onOpenMemory?: (id: string) => void;
  /** What comes first: the nerve cell, or what the memory says. */
  lead?: 'cell' | 'text';
  /** Phones: where it came from starts closed. */
  foldDetails?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const links = getRelationships(m.id);
  const meta = m.metadata ?? {};
  const newer = links.find((l) => l.type === 'contradicts' && l.direction === 'in' && l.other.status === 'active')?.other;
  const cell = <MemoryNeuron m={m} links={links.map((l) => ({ key: l.id, red: l.type === 'contradicts' }))} />;

  return (
    <article className={`mm is-${lead}`}>
      {lead === 'cell' && cell}
      <div className="mm-says">
        <p className="mm-kind">
          <TypeTag type={m.type} />
          <span>{projectLabel(m)}</span>
          <time dateTime={m.createdAt}>{relativeTime(m.createdAt)}</time>
        </p>
        {m.type === 'lesson_learned' && meta.lesson ? (
          <>
            <p className="mm-text">{inCode(String(meta.lesson))}</p>
            <dl className="mm-steps">
              {meta.assumed && (
                <div>
                  <dt>Assumed</dt>
                  <dd>{inCode(String(meta.assumed))}</dd>
                </div>
              )}
              {meta.reality && (
                <div>
                  <dt>What happened</dt>
                  <dd>{inCode(String(meta.reality))}</dd>
                </div>
              )}
            </dl>
          </>
        ) : (
          <p className="mm-text">{inCode(m.content)}</p>
        )}
        {m.type === 'codebase_fact' && (meta.location || meta.evidence) && (
          <div className="mm-place">
            {meta.location && <code>{meta.location}</code>}
            {meta.evidence && <p>{meta.evidence}</p>}
          </div>
        )}
        {m.type === 'session_summary' && Array.isArray(meta.outcomes) && meta.outcomes.length > 0 && (
          <ul className="mm-done">
            {meta.outcomes.map((o: string) => (
              <li key={o}>
                <Check size={15} aria-hidden />
                {o}
              </li>
            ))}
          </ul>
        )}
      </div>

      <MemoryGauges m={m} />
      {lead === 'text' && cell}

      {links.length > 0 && (
        <section>
          <h3>
            Linked memories <em>{links.length}</em>
          </h3>
          <ul className="mm-links">
            {links.slice(0, 12).map((l) => (
              <li key={l.id}>
                <button type="button" onClick={() => onOpenMemory?.(l.other.id)} className={l.type === 'contradicts' ? 'is-red' : undefined}>
                  <small>
                    {EDGE_LABEL[l.type]} · {TYPE_LABEL[l.other.type]}
                  </small>
                  <span>{l.other.content}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3>If it's never used again</h3>
        <MemoryFade m={m} newer={newer} onOpenMemory={onOpenMemory} />
      </section>

      <Fold open={!foldDetails} title="Where it came from">
        <dl className="mm-facts">
          <dt>Project</dt>
          <dd>{projectLabel(m)}</dd>
          <dt>Who gets it</dt>
          <dd>{reachOf(m)}</dd>
          {m.domain && (
            <>
              <dt>Topic</dt>
              <dd>{m.domain}</dd>
            </>
          )}
          {m.source?.session && (
            <>
              <dt>Session</dt>
              <dd>
                <code>{m.source.session}</code>
              </dd>
            </>
          )}
          {m.source?.ref && (
            <>
              <dt>Reference</dt>
              <dd>
                <code>{m.source.ref}</code>
              </dd>
            </>
          )}
          <dt>Learned</dt>
          <dd>
            {formatDate(m.createdAt)} ({relativeTime(m.createdAt)})
          </dd>
          <dt>Last touched</dt>
          <dd>
            {formatDate(m.updatedAt)} ({relativeTime(m.updatedAt)})
          </dd>
          <dt>ID</dt>
          <dd className="mm-id">
            <code>{m.id}</code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(m.id);
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              }}
              aria-label="Copy memory ID"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
            </button>
          </dd>
          {m.tags.length > 0 && (
            <>
              <dt>Tags</dt>
              <dd>{m.tags.join(', ')}</dd>
            </>
          )}
        </dl>
      </Fold>
      <Fold title="Raw record">
        <pre className="mm-raw">{JSON.stringify(m, null, 2)}</pre>
      </Fold>
    </article>
  );
}

function Fold({ title, open = false, children }: { title: ReactNode; open?: boolean; children: ReactNode }) {
  return (
    <details className="mm-fold" open={open || undefined}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}
