import { useEffect, useRef, useState } from 'react';
import { Loader2, RotateCcw, Upload } from 'lucide-react';
import { connectLive, getDataSourceInfo, importDataset, resetToDemo } from '@/lib/data';
import { useUiStore } from '@/lib/ui-store';
import { cn } from '@/lib/utils';

/** Data-source chip: where the memories on screen come from, and how to change it. */
export default function SourceMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useUiStore(); // re-render when the data source swaps
  const info = getDataSourceInfo();
  const [url, setUrl] = useState(() => info.baseUrl ?? 'http://127.0.0.1:9333');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const label =
    info.mode === 'live' ? `Live · ${info.baseUrl?.replace(/^https?:\/\//, '') || 'local'}` : info.mode === 'import' ? 'Imported' : 'Demo data';
  const short = info.mode === 'live' ? 'Live' : info.mode === 'import' ? 'Imported' : 'Demo';

  const connect = async () => {
    setBusy(true);
    setMsg(null);
    const res = await connectLive(url);
    setBusy(false);
    setMsg(res.ok ? { ok: true, text: `Connected: ${getDataSourceInfo().nodeCount} memories.` } : { ok: false, text: res.error ?? 'Could not connect.' });
  };

  const onFile = async (file?: File | null) => {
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
        ? { ok: true, text: `Imported ${res.nodeCount} memories and ${res.edgeCount} links${res.persisted ? '' : ' (this tab only)'}.` }
        : { ok: false, text: res.error },
    );
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Where these memories come from"
        className={cn('rm-chip h-9 px-3', info.mode === 'live' ? 'is-live' : info.mode === 'demo' ? 'is-demo' : '')}
      >
        <i />
        <span className="hidden sm:inline">{label}</span>
        <span className="sm:hidden">{short}</span>
      </button>

      {open && (
        <div className="rm-glass absolute right-0 top-12 z-[70] w-[min(380px,calc(100vw-24px))] p-5">
          <p className="rm-label">Data source</p>
          <p className="mt-2 text-[15px] font-semibold text-hi">{label}</p>
          <p className="mt-1 text-[13px] text-dim">
            {(info.total ?? info.nodeCount).toLocaleString()} memories · {info.edgeCount.toLocaleString()} links.{' '}
            {info.mode === 'demo'
              ? 'Sample data so you can look around. Connect your server to see your own.'
              : info.mode === 'import'
                ? 'Read from a file. Nothing is sent anywhere.'
                : 'Stored in the database of that RealMemory. If a processing model is set up, some memory text is sent to it: see Settings.'}
          </p>

          <div className="rm-rule my-4" />
          <p className="rm-label mb-2">Connect a running server</p>
          <div className="flex gap-2">
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void connect()}
              spellCheck={false}
              className="rm-input rm-mono h-[38px] text-[12.5px]"
              aria-label="Server address"
            />
            <button type="button" disabled={busy} onClick={() => void connect()} className="rm-btn rm-btn-primary disabled:opacity-50">
              {busy && <Loader2 size={13} className="animate-spin" />}
              Connect
            </button>
          </div>

          <p className="rm-label mb-2 mt-4">Or open an export</p>
          <div
            role="button"
            tabIndex={0}
            onClick={() => fileRef.current?.click()}
            onKeyDown={(e) => e.key === 'Enter' && fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              void onFile(e.dataTransfer.files?.[0]);
            }}
            className={cn(
              'flex cursor-pointer items-center gap-3 rounded-[12px] border border-dashed px-3.5 py-3 transition-colors',
              drag ? 'border-red bg-[rgba(250,47,76,0.06)]' : 'border-line-2 hover:border-[#4a5260] hover:bg-surface-2',
            )}
          >
            <Upload size={16} className="shrink-0 text-steel" />
            <span className="text-[12.5px] leading-snug text-dim">
              Drop a <span className="text-steel">/api/graph</span> JSON export here, or click to choose one
            </span>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          {msg && (
            <p className={cn('mt-3 rounded-[10px] px-3 py-2 text-[12.5px]', msg.ok ? 'bg-[rgba(61,220,132,0.08)] text-[#8ff0b9]' : 'bg-[rgba(250,47,76,0.08)] text-red-soft')}>
              {msg.text}
            </p>
          )}
          {info.mode !== 'demo' && (
            <button
              type="button"
              onClick={() => {
                resetToDemo();
                setMsg(null);
              }}
              className="rm-btn rm-btn-quiet mt-3 h-8 px-2 text-[12.5px]"
            >
              <RotateCcw size={13} />
              Back to demo data
            </button>
          )}
        </div>
      )}
    </div>
  );
}
