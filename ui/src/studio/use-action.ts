import { useCallback, useEffect, useRef, useState } from 'react';

/** State of a user-triggered action. */
export type ActionState = 'idle' | 'pending' | 'success' | 'warn' | 'error';

/**
 * Runs an async action and tracks its state for the UI. `run` returns the
 * result, or undefined after a failure (the message is kept in `message`).
 * Success clears itself after a few seconds unless `sticky` is set.
 */
export function useAction() {
  const [state, setState] = useState<ActionState>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const run = useCallback(async <T,>(fn: () => Promise<T>, opts: { success?: string | ((r: T) => string); pending?: string; warn?: (r: T) => string | null; sticky?: boolean } = {}): Promise<T | undefined> => {
    window.clearTimeout(timer.current);
    setState('pending');
    setMessage(opts.pending ?? null);
    try {
      const r = await fn();
      const warn = opts.warn?.(r) ?? null;
      if (warn) {
        setState('warn');
        setMessage(warn);
      } else {
        setState('success');
        setMessage(typeof opts.success === 'function' ? opts.success(r) : opts.success ?? 'Done.');
        if (!opts.sticky) timer.current = window.setTimeout(() => setState('idle'), 4000);
      }
      return r;
    } catch (e) {
      setState('error');
      setMessage((e as Error).message || 'Something went wrong.');
      return undefined;
    }
  }, []);
  const reset = useCallback(() => {
    window.clearTimeout(timer.current);
    setState('idle');
    setMessage(null);
  }, []);
  return { state, message, run, reset, busy: state === 'pending' };
}

