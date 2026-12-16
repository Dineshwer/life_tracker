import { useEffect } from 'react';
import { create } from 'zustand';
import './toast.css';
import { haptic } from '../lib/haptic';
import { playSound } from '../lib/sound';

/* One confirmation bar for the whole app, just above the phone tab bar: "Meditation, full +20 XP · Undo".
   A new toast replaces the current one. Undo runs once and closes the bar. */
interface ToastState { id: number; msg: string; undo?: () => void; ms: number }
const useToastStore = create<{ t: ToastState | null }>(() => ({ t: null }));
let seq = 0;

export function toast(msg: string, opts: { undo?: () => void; ms?: number } = {}) {
  haptic(); playSound('tick');
  useToastStore.setState({ t: { id: ++seq, msg, undo: opts.undo, ms: opts.ms ?? (opts.undo ? 5000 : 3000) } });
}
export const dismissToast = () => useToastStore.setState({ t: null });

export function Toaster() {
  const t = useToastStore((s) => s.t);
  useEffect(() => {
    if (!t) return;
    const h = window.setTimeout(() => { if (useToastStore.getState().t?.id === t.id) dismissToast(); }, t.ms);
    return () => window.clearTimeout(h);
  }, [t]);
  return (
    <div className="toast-host" aria-live="polite" role="status">
      {t && (
        <div className="toast" key={t.id}>
          <span className="toast-msg">{t.msg}</span>
          {t.undo && <button type="button" className="toast-undo" onClick={() => { const u = t.undo; dismissToast(); u?.(); }}>Undo</button>}
        </div>
      )}
    </div>
  );
}
