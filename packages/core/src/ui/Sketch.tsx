import { useEffect, useRef } from 'react';
import type { Stroke } from '../types';

type Props = {
  strokes: Stroke[];
  /** When set, the canvas takes touches and calls back with each finished stroke. */
  pen?: { color: string; width: number; onStroke: (s: Stroke) => void };
};

/** Draws strokes (0..1 coordinates) over a paused frame, and records new ones. */
export function Sketch({ strokes, pen }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef<number[] | null>(null);

  const draw = () => {
    const c = ref.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(r.width * dpr)) {
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const all = live.current && pen ? [...strokes, { color: pen.color, width: pen.width, points: live.current }] : strokes;
    for (const s of all) {
      g.strokeStyle = s.color;
      g.lineWidth = s.width;
      g.beginPath();
      for (let i = 0; i < s.points.length; i += 2) {
        const x = s.points[i] * r.width;
        const y = s.points[i + 1] * r.height;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      if (s.points.length === 2) g.lineTo(s.points[0] * r.width + 0.1, s.points[1] * r.height);
      g.stroke();
    }
  };

  useEffect(() => {
    draw();
    const ro = new ResizeObserver(draw);
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  });

  const point = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * 1000) / 1000, Math.round(((e.clientY - r.top) / r.height) * 1000) / 1000];
  };

  return (
    <canvas
      ref={ref}
      className="sketch"
      style={{ pointerEvents: pen ? 'auto' : 'none' }}
      onPointerDown={(e) => {
        if (!pen) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        live.current = point(e);
        draw();
      }}
      onPointerMove={(e) => {
        if (!pen || !live.current) return;
        live.current.push(...point(e));
        draw();
      }}
      onPointerUp={() => {
        if (!pen || !live.current) return;
        pen.onStroke({ color: pen.color, width: pen.width, points: live.current });
        live.current = null;
      }}
    />
  );
}
