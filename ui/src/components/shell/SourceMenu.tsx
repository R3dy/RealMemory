import { useEffect, useRef, useState } from 'react';
import { connectLive, getDataSourceInfo, importDataset, resetToDemo } from '@/lib/data';
import { useUiStore } from '@/lib/ui-store';
import { Button, Dot } from '@/studio/kit';
import './source.css';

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
    <div ref={ref} className="src">
      <button type="button" className="src-chip" onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Where these memories come from">
        <Dot tone={info.mode === 'live' ? 'ok' : info.mode === 'demo' ? 'pending' : 'idle'} />
        {label}
      </button>

      {open && (
        <div className="src-box">
          <h2>{info.mode === 'demo' ? 'Demo data' : info.mode === 'import' ? 'From a file' : 'Live'}</h2>
          <p>
            {(info.total ?? info.nodeCount).toLocaleString()} memories, {info.edgeCount.toLocaleString()} links.{' '}
            {info.mode === 'demo'
              ? 'Made up, so you can look around.'
              : info.mode === 'import'
                ? 'Read from a file. Nothing is sent anywhere.'
                : 'Stored in the database of that RealMemory. If a processing model is set up, some memory text is sent to it: see Settings.'}
          </p>

          <label htmlFor="src-url">Connect a running RealMemory</label>
          <div className="src-row">
            <input id="src-url" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void connect()} spellCheck={false} autoCapitalize="off" autoCorrect="off" inputMode="url" />
            <Button variant="primary" busy={busy} onClick={() => void connect()}>
              Connect
            </Button>
          </div>

          <button
            type="button"
            className={`src-drop${drag ? ' is-over' : ''}`}
            onClick={() => fileRef.current?.click()}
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
          >
            <strong>Open an export</strong>
            <span>
              A JSON file saved from <code>/api/graph</code>
            </span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          {msg && (
            <p role="status" className={msg.ok ? 'src-ok' : 'src-bad'}>
              {msg.text}
            </p>
          )}
          {info.mode !== 'demo' && (
            <Button
              variant="ghost"
              onClick={() => {
                resetToDemo();
                setMsg(null);
              }}
            >
              Back to demo data
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
