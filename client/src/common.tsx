import { useEffect, useRef, useState } from 'react';
import type { BaseState } from '../../shared/types';
import { createClient } from './net/client';
import type { Db } from './net/db';

declare global { interface Window { FIREBASE_CONFIG?: { databaseURL?: string }; TEST_DB?: Promise<Db> } }

export const BASE_URL = new URL(document.documentElement.dataset.root ?? './', location.href).href.split(/[?#]/)[0];
export const configured = !!(window.TEST_DB || window.FIREBASE_CONFIG?.databaseURL);
const ready: Promise<Db> = window.TEST_DB
  ?? (configured ? import('./net/firebase').then((m) => m.firebaseDb(window.FIREBASE_CONFIG!)) : new Promise<Db>(() => {}));
export const client = createClient(ready, BASE_URL);
export const socket = client.bus;
export const send = client.send;

/** вызывает attach при каждом (пере)подключении и возвращает живое состояние */
export function useLive<S extends BaseState>(attach: (() => void) | null, key: string) {
  const [state, setState] = useState<(S & { at: number }) | null>(null);
  const [online, setOnline] = useState(socket.connected);
  const ref = useRef(attach);
  ref.current = attach;
  useEffect(() => {
    const up = () => { setOnline(true); ref.current?.(); };
    const down = () => setOnline(false);
    const onState = (s: S) => setState({ ...s, at: performance.now() });
    socket.on('connect', up); socket.on('disconnect', down); socket.on('state', onState);
    setOnline(socket.connected);
    if (socket.connected) ref.current?.();
    return () => { socket.off('connect', up); socket.off('disconnect', down); socket.off('state', onState); };
  }, []);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } if (socket.connected) ref.current?.(); }, [key]);
  return { state, setState, online };
}

export function useTimeLeft(s: { remainingMs: number; paused: boolean; at: number } | null) {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 100); return () => clearInterval(id); }, []);
  if (!s) return 0;
  return Math.max(0, s.remainingMs - (s.paused ? 0 : performance.now() - s.at));
}

export const store = {
  get(k: string) { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* приватный режим */ } },
};

export const SHAPES = ['★', '●', '▲', '■'];

export function Snow({ count = 90 }: { count?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = ref.current!, g = c.getContext('2d')!;
    const flakes = Array.from({ length: count }, () => ({ x: Math.random(), y: Math.random(), r: 1 + Math.random() * 3.5, v: 0.02 + Math.random() * 0.05, p: Math.random() * 7 }));
    let raf = 0, last = performance.now();
    const draw = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      if (c.width !== innerWidth || c.height !== innerHeight) { c.width = innerWidth; c.height = innerHeight; }
      g.clearRect(0, 0, c.width, c.height); g.fillStyle = 'rgba(255,255,255,.75)';
      for (const f of flakes) {
        f.y += f.v * dt * (0.6 + f.r / 3); if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
        g.beginPath(); g.arc(f.x * c.width + Math.sin(t / 1400 + f.p) * 16, f.y * c.height, f.r, 0, 7); g.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [count]);
  return <canvas ref={ref} className="snow" aria-hidden />;
}

export function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!;
    const colors = ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#f72585', '#fff'];
    const bits = Array.from({ length: 260 }, () => ({ x: Math.random(), y: -Math.random() * 1.2, vx: (Math.random() - 0.5) * 0.08, vy: 0.12 + Math.random() * 0.22, a: Math.random() * 7, w: 6 + Math.random() * 10, col: colors[Math.floor(Math.random() * colors.length)] }));
    let raf = 0, last = performance.now();
    const draw = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      c.width = innerWidth; c.height = innerHeight;
      for (const b of bits) {
        b.y += b.vy * dt; b.x += b.vx * dt; b.a += dt * 6; if (b.y > 1.05) b.y = -0.05;
        g.save(); g.translate(b.x * c.width, b.y * c.height); g.rotate(b.a); g.fillStyle = b.col; g.fillRect(-b.w / 2, -b.w / 4, b.w, (b.w / 2) * Math.abs(Math.cos(b.a)) + 1); g.restore();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="confetti" aria-hidden />;
}

export function Garland() {
  return <div className="garland" aria-hidden>{Array.from({ length: 32 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 4) * 0.35}s` }} />)}</div>;
}

export function Tree({ className }: { className: string }) {
  return (
    <svg className={`tree ${className}`} viewBox="0 0 120 170" aria-hidden>
      <rect x="51" y="140" width="18" height="24" rx="3" fill="#6b4226" />
      <path d="M60 14 100 70H82l28 40H88l26 36H6l26-36H10l28-40H20Z" fill="#14754c" stroke="#e8f6ff" strokeWidth="2" strokeLinejoin="round" />
      {[[48, 58], [72, 66], [38, 96], [66, 100], [86, 130], [32, 134], [58, 128]].map(([x, y], i) => <circle key={i} className="bauble" cx={x} cy={y} r="5" fill={['#ffd166', '#ef476f', '#4cc9f0'][i % 3]} style={{ animationDelay: `${i * 0.3}s` }} />)}
      <text x="60" y="24" textAnchor="middle" fontSize="28" fill="#ffd166">★</text>
    </svg>
  );
}
