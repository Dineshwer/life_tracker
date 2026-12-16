import { create } from 'zustand';
import type { Win } from './detect';

/* The celebration queue: one at a time, each win once (keys kept in localStorage). */
const FIRED_KEY = 'ledger-celebrated';
export const loadFired = (): string[] => { try { const v = JSON.parse(localStorage.getItem(FIRED_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const markFired = (key: string) => { try { const f = loadFired().filter((k) => k !== key); f.push(key); localStorage.setItem(FIRED_KEY, JSON.stringify(f.slice(-400))); } catch { /* ignore */ } };

interface Q { queue: Win[] }
export const useQ = create<Q>(() => ({ queue: [] }));

/** Show a win (once per key). Exported for other screens and tests. */
export function celebrate(w: Win, force = false) {
  if (!force && (loadFired().includes(w.key) || useQ.getState().queue.some((q) => q.key === w.key))) return;
  if (!w.key.startsWith('qa:')) markFired(w.key);
  useQ.setState((s) => ({ queue: [...s.queue, w] }));
}
export const next = () => useQ.setState((s) => ({ queue: s.queue.slice(1) }));

