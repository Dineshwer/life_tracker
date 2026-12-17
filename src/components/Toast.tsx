import { useEffect, useState } from 'react';
import { create } from 'zustand';
import './toast.css';
import { playSound } from '../lib/sound';

/* One confirmation bar for the whole app, just above the phone tab bar: "Meditation, full +20 XP · Undo".
   A new toast replaces the current one. Undo runs once and closes the bar. */
interface ToastState { id: number; msg: string; undo?: () => void; ms: number }
const useToastStore = create<{ t: ToastState | null }>(() => ({ t: null }));
let seq = 0;

export function toast(msg: string, opts: { undo?: () => void; ms?: number } = {}) {
  playSound('tick'); // no vibration: toasts are confirmations, not key moments (callers buzz for the ones that are)
  useToastStore.setState({ t: { id: ++seq, msg, undo: opts.undo, ms: opts.ms ?? (opts.undo ? 5000 : 3000) } });
}
export const dismissToast = () => useToastStore.setState({ t: null });

export function Toaster() {
  const t = useToastStore((s) => s.t);
  // the toast on screen lags one step behind the store so the old one can slide out before the next comes in
  const [shown, setShown] = useState<ToastState | null>(t);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!t) return;
    const h = window.setTimeout(() => { if (useToastStore.getState().t?.id === t.id) dismissToast(); }, t.ms);
    return () => window.clearTimeout(h);
  }, [t]);
  useEffect(() => {
    if (t?.id === shown?.id) return;
    if (!shown || matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(t); return; } // nothing to slide out
    setLeaving(true);
    const h = window.setTimeout(() => { setLeaving(false); setShown(useToastStore.getState().t); }, t ? 120 : 180);
    return () => window.clearTimeout(h);
  }, [t, shown]);
  return (
    <div className="toast-host" aria-live="polite" role="status">
      {shown && (
        <div className={`toast${leaving ? ' leaving' : ''}`} key={shown.id}>
          <span className="toast-msg">{shown.msg}</span>
          {shown.undo && <button type="button" className="toast-undo" onClick={() => { const u = shown.undo; dismissToast(); u?.(); }}>Undo</button>}
        </div>
      )}
    </div>
  );
}
