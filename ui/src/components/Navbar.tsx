import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { FileJson, Loader2, RotateCcw, Search, Settings, Upload } from 'lucide-react';
import { uiStore, useUiStore, requestCommandPalette } from '@/lib/ui-store';
import { connectLive, getDataSourceInfo, importDataset, resetToDemo } from '@/lib/data';
import { cn } from '@/lib/utils';
import { NAV_ITEMS } from '@/lib/nav';

function ScopeToggle() {
  const { scope } = useUiStore();
  const options = ['project', 'global', 'all'] as const;
  return (
    <div role="group" aria-label="Memory scope" className="relative hidden items-center rounded-full border border-[#333b47] bg-space p-[3px] lg:flex">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => uiStore.set({ scope: o })}
          className={cn(
            'relative z-10 rounded-full px-3 py-1 text-[12.5px] font-semibold capitalize transition-colors duration-200',
            scope === o ? 'text-hi' : 'text-dim hover:text-hi',
          )}
        >
          {scope === o && (
            <span className="absolute inset-0 -z-10 rounded-full bg-raise-2 ring-1 ring-[#3d4552] transition-all" />
          )}
          {o}
        </button>
      ))}
    </div>
  );
}

function SettingsMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const ui = useUiStore();

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Display settings"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'grid h-[34px] w-[34px] place-items-center rounded-full border border-[#333b47] bg-space text-dim transition-colors hover:bg-raise hover:text-hi',
          open && 'bg-raise text-hi',
        )}
      >
        <Settings size={16} />
      </button>
      {open && (
        <div className="holo-panel holo-panel-solid absolute right-0 top-11 z-50 w-64 p-4">
          <div className="micro-label mb-3">Graph display</div>
          <label className="flex cursor-pointer items-center justify-between py-1.5 text-[13px] text-mid">
            Auto-rotation
            <input
              type="checkbox"
              checked={ui.autoRotate}
              onChange={(e) => uiStore.set({ autoRotate: e.target.checked })}
              className="h-3.5 w-3.5 accent-[#fa2f4c]"
            />
          </label>
          <label className="block py-1.5 text-[13px] text-mid">
            <span className="mb-1 flex justify-between">
              Pulse density
              <span className="font-mono text-[11px] text-hi">{ui.pulseDensity.toFixed(2)}</span>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={ui.pulseDensity}
              onChange={(e) => uiStore.set({ pulseDensity: Number(e.target.value) })}
              className="w-full accent-[#fa2f4c]"
            />
          </label>
          <label className="block py-1.5 text-[13px] text-mid">
            <span className="mb-1 flex justify-between">
              Glow
              <span className="font-mono text-[11px] text-hi">{ui.glowIntensity.toFixed(2)}</span>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={ui.glowIntensity}
              onChange={(e) => uiStore.set({ glowIntensity: Number(e.target.value) })}
              className="w-full accent-[#fa2f4c]"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between py-1.5 text-[13px] text-mid">
            Reduced motion
            <input
              type="checkbox"
              checked={ui.reducedMotion}
              onChange={(e) => uiStore.set({ reducedMotion: e.target.checked })}
              className="h-3.5 w-3.5 accent-[#fa2f4c]"
            />
          </label>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Connection chip — live API link / JSON import / demo simulation
// ---------------------------------------------------------------------------

const CHIP_STYLES = {
  live: { chip: 'is-ok', dot: 'bg-ok' },
  import: { chip: 'is-info', dot: 'bg-mid' },
  demo: { chip: 'is-warn', dot: 'bg-reactor' },
} as const;

function ConnectionChip() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { dataVersion } = useUiStore();
  const info = getDataSourceInfo(); // re-read on every dataVersion bump
  const [url, setUrl] = useState(() => getDataSourceInfo().baseUrl ?? 'http://127.0.0.1:9333');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  // keep the input in sync when a live link is established elsewhere
  useEffect(() => {
    if (info.mode === 'live' && info.baseUrl) setUrl(info.baseUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion]);

  const style = CHIP_STYLES[info.mode];
  const chipLabel =
    info.mode === 'live'
      ? `Live · ${info.baseUrl?.replace(/^https?:\/\//, '') ?? ''}`
      : info.mode === 'import'
        ? 'Imported dataset'
        : 'Demo data';

  const handleConnect = async () => {
    setBusy(true);
    setMsg(null);
    const res = await connectLive(url);
    setBusy(false);
    setMsg(
      res.ok
        ? { ok: true, text: `Connected. ${getDataSourceInfo().nodeCount} memories from ${url}` }
        : { ok: false, text: res.error ?? 'Connection failed.' },
    );
  };

  const handleFile = async (file: File | undefined | null) => {
    if (!file) return;
    setMsg(null);
    let json: unknown;
    try {
      json = JSON.parse(await file.text());
    } catch {
      setMsg({ ok: false, text: `${file.name} is not valid JSON.` });
      return;
    }
    const res = importDataset(json);
    setMsg(
      res.ok
        ? {
            ok: true,
            text: `Imported ${res.nodeCount} memories and ${res.edgeCount} links${res.persisted ? '' : ' (this session only: browser storage is full)'}`,
          }
        : { ok: false, text: res.error },
    );
  };

  return (
    <div ref={ref} className="relative hidden md:block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Data source"
        className={cn('rh-chip', style.chip)}
      >
        <i />
        {chipLabel}
      </button>

      {open && (
        <div className="holo-panel holo-panel-solid absolute right-0 top-11 z-50 w-[360px] p-4">
          {/* current mode */}
          <div className="mb-3 flex items-center gap-2">
            <span className={cn('h-2 w-2 rounded-full', style.dot)} />
            <span className="font-display text-[15px] font-semibold text-hi">{chipLabel}</span>
            <span className="ml-auto font-mono text-[11px] text-dim">
              {info.nodeCount} memories · {info.edgeCount} links
            </span>
          </div>

          {/* live connect */}
          <div className="micro-label mb-1.5">Connect to a running server</div>
          <div className="flex gap-1.5">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleConnect();
              }}
              placeholder="http://127.0.0.1:9333"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-lg border border-[#333b47] bg-void px-2.5 py-2 font-mono text-[12px] text-hi outline-none placeholder:text-dim focus:border-arc"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConnect()}
              className="rh-btn rh-btn-primary shrink-0 disabled:opacity-50"
            >
              {busy && <Loader2 size={12} className="animate-spin" />}
              Connect
            </button>
          </div>

          {/* file import */}
          <div className="micro-label mb-1.5 mt-4">Or import a JSON export</div>
          <div
            role="button"
            tabIndex={0}
            onClick={() => fileRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') fileRef.current?.click();
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              void handleFile(e.dataTransfer.files?.[0]);
            }}
            className={cn(
              'flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border border-dashed px-3 py-4 text-center transition-colors',
              drag ? 'border-arc bg-[rgba(250,47,76,0.06)]' : 'border-[#333b47] hover:border-[#4a5361] hover:bg-raise',
            )}
          >
            <Upload size={16} className="text-mid" />
            <span className="text-[12.5px] text-mid">
              Drop <span className="text-hi">my-memories.json</span> here or click to browse
            </span>
            <span className="font-mono text-[10.5px] leading-relaxed text-dim">
              Run <code className="text-mid">npx realmemory-mcp --ui</code> locally, then
              <br />
              <code className="text-mid">curl http://127.0.0.1:9333/api/graph?limit=2000 &gt; my-memories.json</code>
              <br />
              and drop the file here
            </span>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              void handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          {/* status + reset */}
          {msg && (
            <div
              className={cn(
                'mt-3 flex items-start gap-1.5 rounded-lg border px-2.5 py-2 text-[12px] leading-snug',
                msg.ok
                  ? 'border-[rgba(34,197,94,0.35)] bg-[rgba(34,197,94,0.07)] text-[#86efac]'
                  : 'border-[rgba(250,47,76,0.35)] bg-[rgba(250,47,76,0.07)] text-arc-soft',
              )}
            >
              <FileJson size={11} className="mt-[1px] shrink-0" />
              {msg.text}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              resetToDemo();
              setMsg({ ok: true, text: 'Demo data restored.' });
            }}
            className="rh-btn mt-3 w-full"
          >
            <RotateCcw size={13} /> Back to demo data
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Header, built like the Lab Workspace header: product name on the left,
 * then search, data-source chip, scope and display settings on the right.
 */
export default function Navbar() {
  // Live version badge — fetched from the backend /version route
  // (single source: src/version.ts). Degrades to no suffix on failure.
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    let alive = true;
    fetch("/version")
      .then((r) => r.json())
      .then((d: { version?: string }) => {
        if (alive && typeof d.version === "string" && d.version.length > 0) {
          setAppVersion(d.version);
        }
      })
      .catch(() => {
        /* backend unavailable — badge shows plain label */
      });
    return () => {
      alive = false;
    };
  }, []);
  const page =
    NAV_ITEMS.find((n) => (n.to === '/' ? pathname === '/' : pathname.startsWith(n.to)))?.title ?? 'Memory graph';
  return (
    <header className="relative z-50 flex h-[60px] w-full items-center gap-3 border-b border-panel-border bg-void px-3 md:px-4">
      <Link to="/" className="flex min-w-0 shrink-0 items-center gap-2.5 rounded-xl py-1 pl-1 pr-2.5 hover:bg-space">
        <img src="/brand/realhax-app-icon.svg" alt="" className="h-[30px] w-[30px] rounded-lg md:hidden" />
        <span className="grid min-w-0 leading-[1.2]">
          <strong className="font-display text-[18px] font-semibold text-hi">RealMemory</strong>
          <small className="truncate text-[12.5px] text-dim">
            {page}
            <span className="hidden sm:inline">{appVersion ? ` · v${appVersion}` : ''} · by RealHax</span>
          </small>
        </span>
      </Link>

      <div className="ml-auto hidden w-full max-w-[340px] md:block">
        <button
          type="button"
          onClick={requestCommandPalette}
          className="flex h-[34px] w-full items-center gap-2 rounded-full border border-[#333b47] bg-space px-3.5 text-left text-[13px] text-dim transition-colors hover:border-[#4a5361] hover:bg-raise"
        >
          <Search size={14} />
          <span className="flex-1">Search memories</span>
          <kbd className="rounded border border-[#333b47] px-1.5 font-mono text-[10.5px] text-dim">⌘K</kbd>
        </button>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-2 md:ml-0">
        <ConnectionChip />
        <ScopeToggle />
        <SettingsMenu />
      </div>
    </header>
  );
}
