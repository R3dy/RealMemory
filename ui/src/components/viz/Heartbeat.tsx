import { useCallback, useEffect, useRef } from 'react';
import { useUiStore } from '@/lib/ui-store';
import { useCanvas } from './motion';
import './viz.css';

/** One answered check: when, and how long the answer took. `ms` null: no answer. */
export interface Beat {
  at: number;
  ms: number | null;
}

const WINDOW_S = 26;

/**
 * A trace that scrolls to the left. Each beat is one real answer from the
 * service; when it stops answering the line stays flat.
 */
export function Heartbeat({ beats, height = 86 }: { beats: Beat[]; height?: number }) {
  const { reducedMotion } = useUiStore();
  const latest = useRef(beats);
  useEffect(() => {
    latest.current = beats;
  }, [beats]);
  // With less motion nothing scrolls, so each new beat has to paint the trace again.
  const fresh = reducedMotion ? beats : null;
  const draw = useCallback((g: CanvasRenderingContext2D, w: number, h: number) => {
    const now = Date.now();
    const mid = h * 0.62;
    const X = (at: number) => w - 8 - ((now - at) / 1000 / WINDOW_S) * w;
    // The shape of a heartbeat, in seconds after the answer and share of the height.
    const wave: [number, number][] = [
      [-0.34, 0], [-0.24, 0.07], [-0.14, 0], [-0.07, -0.09], [0, 0.56], [0.07, -0.24], [0.14, 0], [0.32, 0.12], [0.48, 0],
    ];
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(0, mid);
    for (const b of fresh ?? latest.current) {
      if (b.ms === null) continue;
      for (const [s, v] of wave) {
        const x = X(b.at + s * 1000);
        if (x >= 0 && x <= w - 8) g.lineTo(x, mid - v * h);
      }
    }
    g.lineTo(w - 8, mid);
    const fade = g.createLinearGradient(0, 0, w, 0);
    fade.addColorStop(0, 'rgba(250,47,76,0)');
    fade.addColorStop(0.35, 'rgba(250,47,76,.55)');
    fade.addColorStop(1, 'rgba(250,47,76,1)');
    g.strokeStyle = fade;
    g.lineWidth = 6;
    g.globalAlpha = 0.16;
    g.stroke();
    g.globalAlpha = 1;
    g.lineWidth = 1.8;
    g.stroke();
    g.fillStyle = '#ff8b9b';
    g.beginPath();
    g.arc(w - 8, mid, 3, 0, 7);
    g.fill();
  }, [fresh]);
  return <canvas ref={useCanvas(draw)} className="vz-heartbeat" style={{ height }} role="img" aria-label="Each beat is an answer from the service" />;
}
