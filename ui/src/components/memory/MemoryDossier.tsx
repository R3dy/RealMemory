import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  FileCode2,
  GitBranch,
  Link2,
} from "lucide-react";
import { getRelationships, type Memory } from "@/lib/data";
import {
  EDGE_LABEL,
  TYPE_HINT,
  archiveLine,
  daysUntilArchive,
  formatDate,
  halfLifeDays,
  neverFades,
  projectedWeight,
  relativeTime,
} from "@/lib/memory-model";
import { projectLabel, reachOf } from "@/lib/projects";
import { cn } from "@/lib/utils";
import { StrengthPill, TypeTag } from "./parts";

/**
 * Everything RealMemory knows about one memory: what it says, how strong it
 * is, where it came from, what it links to and when it will fade out.
 */
export default function MemoryDossier({
  memory: m,
  onOpenMemory,
  dense = false,
  foldDetails = false,
}: {
  memory: Memory;
  onOpenMemory?: (id: string) => void;
  dense?: boolean;
  /**
   * Phones: fold provenance (project, session, ids, dates) into a closed
   * section so the reading view leads with what the memory says.
   */
  foldDetails?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [raw, setRaw] = useState(false);
  const links = getRelationships(m.id);
  const meta = m.metadata ?? {};

  return (
    <article className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <TypeTag type={m.type} />
          <span className="text-faint">·</span>
          <span className="text-[13px] text-dim">{projectLabel(m)}</span>
          <span className="ml-auto">
            <StrengthPill m={m} />
          </span>
        </div>
        <p className="text-[12.5px] text-faint">{TYPE_HINT[m.type]}</p>
      </header>

      {/* what it says */}
      {m.type === "lesson_learned" && meta.lesson ? (
        <div className="flex flex-col gap-2">
          <Step label="Assumed" text={meta.assumed} />
          <Step label="Reality" text={meta.reality} />
          <Step label="Lesson" text={meta.lesson} strong />
        </div>
      ) : (
        <p
          className={cn(
            "text-hi",
            dense
              ? "text-[17px] leading-[1.5]"
              : "text-[17px] leading-[1.6] tracking-[-0.005em] [overflow-wrap:anywhere] md:text-[20px] md:leading-[1.5]",
          )}
        >
          {m.content}
        </p>
      )}

      {m.type === "codebase_fact" && (meta.location || meta.evidence) && (
        <div className="rm-card flex flex-col gap-2 rounded-[14px] p-4">
          {meta.location && (
            <p className="flex items-center gap-2 text-[13px]">
              <FileCode2 size={14} className="shrink-0 text-amber" />
              <span className="rm-mono text-steel">{meta.location}</span>
            </p>
          )}
          {meta.evidence && (
            <p className="text-[13px] text-dim">{meta.evidence}</p>
          )}
        </div>
      )}

      {m.type === "session_summary" &&
        Array.isArray(meta.outcomes) &&
        meta.outcomes.length > 0 && (
          <ul className="flex flex-col gap-2">
            {meta.outcomes.map((o: string) => (
              <li
                key={o}
                className="flex items-start gap-2.5 text-[14px] text-steel"
              >
                <Check size={15} className="mt-[3px] shrink-0 text-green" />
                {o}
              </li>
            ))}
          </ul>
        )}

      {/* numbers */}
      <div className={cn("grid gap-px overflow-hidden rounded-[14px] border border-line bg-line", dense ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4")}>
        <Stat label="Weight" value={m.weight.toFixed(2)} />
        <Stat label="Confidence" value={`${Math.round(m.confidence * 100)}%`} />
        <Stat label="Recalls" value={String(m.accessCount)} />
        <Stat label="Reinforced" value={String(m.reinforcementCount)} />
      </div>

      <Lifecycle
        m={m}
        newer={links.find((l) => l.type === "contradicts" && l.direction === "in" && l.other.status === "active")?.other}
        onOpenMemory={onOpenMemory}
      />

      {links.length > 0 && (
        <section>
          <h3 className="rm-label mb-2.5 flex items-center gap-2">
            <Link2 size={12} /> Linked memories · {links.length}
          </h3>
          <ul className="flex flex-col gap-1.5">
            {links.slice(0, dense ? 5 : 12).map((l) => (
              <li key={l.id}>
                <button
                  type="button"
                  onClick={() => onOpenMemory?.(l.other.id)}
                  className="group flex w-full items-start gap-3 rounded-[12px] border border-transparent px-3 py-2.5 text-left transition-colors hover:border-line hover:bg-surface-2"
                >
                  <span
                    className={cn(
                      "rm-mono mt-[2px] w-[92px] shrink-0 text-[10.5px] uppercase tracking-[0.1em]",
                      l.type === "contradicts" ? "text-red-soft" : "text-dim",
                    )}
                  >
                    {EDGE_LABEL[l.type]}
                  </span>
                  <span className="line-clamp-2 text-[13.5px] text-steel group-hover:text-hi">
                    {l.other.content}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Fold
        fold={foldDetails}
        title={
          <>
            <GitBranch size={12} /> Where it came from
          </>
        }
      >
        <dl className="grid grid-cols-[110px_1fr] gap-x-4 gap-y-2 text-[13px]">
          <dt className="text-faint">Project</dt>
          <dd className="text-steel">{projectLabel(m)}</dd>
          <dt className="text-faint">Who gets it</dt>
          <dd className="text-steel">{reachOf(m)}</dd>
          {m.domain && (
            <>
              <dt className="text-faint">Topic</dt>
              <dd className="text-steel">{m.domain}</dd>
            </>
          )}
          {m.source?.session && (
            <>
              <dt className="text-faint">Session</dt>
              <dd className="rm-mono text-steel">{m.source.session}</dd>
            </>
          )}
          {m.source?.ref && (
            <>
              <dt className="text-faint">Reference</dt>
              <dd className="rm-mono text-steel">{m.source.ref}</dd>
            </>
          )}
          <dt className="text-faint">Learned</dt>
          <dd className="text-steel">
            {formatDate(m.createdAt)}{" "}
            <span className="text-faint">({relativeTime(m.createdAt)})</span>
          </dd>
          <dt className="text-faint">Last touched</dt>
          <dd className="text-steel">
            {formatDate(m.updatedAt)}{" "}
            <span className="text-faint">({relativeTime(m.updatedAt)})</span>
          </dd>
          <dt className="text-faint">ID</dt>
          <dd className="flex min-w-0 items-center gap-2">
            <span className="rm-mono truncate text-[12px] text-dim">
              {m.id}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(m.id);
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              }}
              className="text-faint hover:text-hi"
              aria-label="Copy memory ID"
            >
              {copied ? (
                <Check size={13} className="text-green" />
              ) : (
                <Copy size={13} />
              )}
            </button>
          </dd>
        </dl>
      </Fold>

      {m.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {m.tags.map((t) => (
            <span key={t} className="rm-tag">
              #{t}
            </span>
          ))}
        </div>
      )}

      <section>
        <button
          type="button"
          onClick={() => setRaw((r) => !r)}
          aria-expanded={raw}
          className={cn("rm-label flex items-center gap-1.5 hover:text-steel", foldDetails && "min-h-11 w-full")}
        >
          <ChevronDown
            size={12}
            className={cn("transition-transform", raw ? "" : "-rotate-90")}
          />{" "}
          Raw record
        </button>
        {raw && (
          <pre className="rm-mono mt-2 max-h-[280px] overflow-auto rounded-[12px] border border-line bg-[#0b0e12] p-3 text-[11.5px] leading-relaxed text-dim">
            {JSON.stringify(m, null, 2)}
          </pre>
        )}
      </section>
    </article>
  );
}

/** A section that is either always open or, on phones, a closed disclosure. */
function Fold({
  fold,
  title,
  children,
}: {
  fold: boolean;
  title: ReactNode;
  children: ReactNode;
}) {
  if (!fold)
    return (
      <section>
        <h3 className="rm-label mb-2.5 flex items-center gap-2">{title}</h3>
        {children}
      </section>
    );
  return (
    <details className="group rounded-[14px] border border-line">
      <summary className="rm-label flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown size={14} className="ml-auto transition-transform group-open:rotate-180" />
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}

function Step({
  label,
  text,
  strong,
}: {
  label: string;
  text?: string;
  strong?: boolean;
}) {
  if (!text) return null;
  return (
    <div
      className={cn(
        "relative rounded-[14px] border p-4 pl-5",
        strong
          ? "border-[rgba(250,47,76,0.35)] bg-[rgba(250,47,76,0.06)]"
          : "border-line bg-surface",
      )}
    >
      <span
        className={cn(
          "absolute left-0 top-4 h-5 w-[2px]",
          strong ? "bg-red" : "bg-line-2",
        )}
      />
      <p className={cn("rm-label mb-1", strong && "text-red-soft")}>{label}</p>
      <p
        className={cn(
          "leading-[1.5]",
          strong ? "text-[17px] text-hi" : "text-[14.5px] text-steel",
        )}
      >
        {text}
      </p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-surface px-3 py-3">
      <p className="rm-label text-[9.5px]">{label}</p>
      <p className="rm-num mt-1 text-[20px]">{value}</p>
    </div>
  );
}

/** Weight today and where it goes if the agent never uses this memory again. */
function Lifecycle({ m, newer, onOpenMemory }: { m: Memory; newer?: Memory; onOpenMemory?: (id: string) => void }) {
  const [now] = useState(() => Date.now());
  const archived = m.status === "archived";
  const days = daysUntilArchive(m);
  const horizon = Math.max(
    30,
    Math.min(150, Math.ceil((days ?? 30) / 10) * 10 + 10),
  );
  const line = archiveLine();
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(320);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(200, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [archived]);
  const H = 96;
  const px = (d: number) => 8 + (d / horizon) * (W - 16);
  const py = (w: number) => 10 + (1 - w) * (H - 26);
  let path = "";
  for (let d = 0; d <= horizon; d += horizon / 60) {
    path += `${d === 0 ? "M" : "L"}${px(d).toFixed(1)},${py(projectedWeight(m.weight, d)).toFixed(1)}`;
  }
  const archiveDate =
    days !== null ? new Date(now + days * 86_400_000) : null;

  return (
    <section>
      <h3 className="rm-label mb-2.5">If it's never used again</h3>
      <div className="rm-card rounded-[14px] p-4">
        {archived ? (
          <p className="text-[13.5px] text-dim">
            This memory is archived, so agents no longer get it.
          </p>
        ) : neverFades(m) && newer ? (
          <div className="flex flex-col items-start gap-3 text-[13.5px] text-dim">
            <p>Nothing changes. A newer memory replaced this one, and agents follow that instead.</p>
            {onOpenMemory && (
              <button type="button" className="rm-btn min-h-[44px]" onClick={() => onOpenMemory(newer.id)}>
                Open the newer one
              </button>
            )}
          </div>
        ) : neverFades(m) ? (
          <p className="text-[13.5px] text-dim">
            Nothing changes. {m.type === "user_preference" ? "It's a preference" : "It replaced a preference"}, so it stays until you change it. Agents in {m.projectId ? "its" : "every"} project get it when they start a task.
          </p>
        ) : (
          <>
            <div ref={box}>
              <svg
                width={W}
                height={H}
                viewBox={`0 0 ${W} ${H}`}
                className="block"
                role="img"
                aria-label="How its weight falls if nobody uses it again"
              >
                <line
                  x1={8}
                  x2={W - 8}
                  y1={py(line)}
                  y2={py(line)}
                  stroke="#fa2f4c"
                  strokeOpacity={0.5}
                  strokeDasharray="3 4"
                />
                <path d={path} fill="none" stroke="#cdd7dc" strokeWidth={1.6} />
                {days !== null && days <= horizon && (
                  <g>
                    <line
                      x1={px(days)}
                      x2={px(days)}
                      y1={py(line) - 8}
                      y2={py(line) + 8}
                      stroke="#fa2f4c"
                    />
                    <circle
                      cx={px(days)}
                      cy={py(line)}
                      r={3}
                      fill="#fa2f4c"
                    />
                  </g>
                )}
                <circle cx={px(0)} cy={py(m.weight)} r={4} fill="#f4f2ee" />
                <text
                  x={px(0) + 8}
                  y={py(m.weight) + 4}
                  fontSize={10}
                  fill="#929aa6"
                  fontFamily="JetBrains Mono"
                >
                  today {m.weight.toFixed(2)}
                </text>
                <text
                  x={W - 8}
                  y={H - 2}
                  fontSize={9.5}
                  fill="#6b7380"
                  fontFamily="JetBrains Mono"
                  textAnchor="end"
                >
                  +{horizon}d
                </text>
              </svg>
            </div>
            <p className="mt-2 text-[13px] text-dim">
              {archiveDate ? (
                <>
                  Would be archived around{" "}
                  <span className="text-hi">
                    {formatDate(archiveDate.getTime())}
                  </span>{" "}
                  ({Math.round(days!)} days from now). Each recall resets the clock.
                </>
              ) : (
                "Already below the archive line."
              )}{" "}
              <span className="text-faint">
                Unused, it loses half its weight about every{" "}
                {Math.round(halfLifeDays())} days.
              </span>
            </p>
          </>
        )}
      </div>
    </section>
  );
}
