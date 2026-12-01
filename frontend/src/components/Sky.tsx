import { useEffect, useRef } from 'react';
import type { Kind } from '../types';
import { skyGradient } from '../theme';

interface Props { kind?: Kind; isDay?: boolean }

// A full-page sky: gradient by condition, with falling rain or snow when it is
// wet. Honors reduced-motion by drawing nothing that moves.
export function Sky({ kind, isDay }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [top, bottom] = skyGradient(kind, isDay);
  const falling = kind === 'rain' || kind === 'drizzle' || kind === 'storm' || kind === 'snow';

  useEffect(() => {
    const el = canvas.current;
    if (!el || !falling || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el?.getContext('2d')?.clearRect(0, 0, el.width, el.height);
      return;
    }
    const ctx = el.getContext('2d')!;
    const snow = kind === 'snow';
    const heavy = kind === 'rain' || kind === 'storm';
    let w = 0, h = 0, raf = 0;
    type Drop = { x: number; y: number; v: number; l: number };
    let drops: Drop[] = [];
    const resize = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      w = el.clientWidth; h = el.clientHeight;
      el.width = w * dpr; el.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round((w * h) / (snow ? 9000 : heavy ? 5200 : 9000));
      drops = Array.from({ length: count }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        v: snow ? 0.4 + Math.random() * 0.9 : 7 + Math.random() * 7,
        l: snow ? 1 + Math.random() * 2 : 8 + Math.random() * 12,
      }));
    };
    const frame = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(190, 215, 255, 0.35)';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.lineWidth = 1;
      for (const d of drops) {
        if (snow) { ctx.beginPath(); ctx.arc(d.x, d.y, d.l, 0, 6.3); ctx.fill(); d.x += Math.sin(d.y / 40) * 0.4; }
        else { ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.l * 0.18, d.y + d.l); ctx.stroke(); d.x -= d.v * 0.18; }
        d.y += d.v;
        if (d.y > h) { d.y = -20; d.x = Math.random() * w; }
        if (d.x < -20) d.x = w + 10;
      }
      raf = requestAnimationFrame(frame);
    };
    resize();
    addEventListener('resize', resize);
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', resize); };
  }, [falling, kind]);

  return (
    <div className="sky" style={{ ['--sky-top' as string]: top, ['--sky-bottom' as string]: bottom }} aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}
