import { useStore } from '../store';

/* Vibration for key moments only: a habit or task done, a long-press action, your own big wins, the gym timer reaching zero.
   Not on navigation, swipes or ordinary toasts. On by default; Settings → Vibration turns it off (per person, synced kv).
   Android only: iPhones ignore vibration in web apps. Never throws. */
export const HAPTICS_KEY = 'ledger-haptics';
const isOn = (kv: { id: string; value: string }[]) => kv.find((k) => k.id === HAPTICS_KEY)?.value !== 'off';
export function useHapticsOn(): boolean { return useStore((s) => isOn(s.kv)); }
export function setHapticsOn(v: boolean) { useStore.getState().setKV(HAPTICS_KEY, v ? 'on' : 'off'); if (v) haptic('done'); }

/** tap: a light tick (long-press fired). done: something completed. big: a big win. */
export type Haptic = 'tap' | 'done' | 'big';
const PATTERN: Record<Haptic, number | number[]> = { tap: 8, done: 12, big: [14, 60, 22] };
let last = 0;
export function haptic(kind: Haptic = 'tap') {
  try {
    if (typeof navigator === 'undefined' || !('vibrate' in navigator)) return;
    if (!isOn(useStore.getState().kv)) return;
    const now = Date.now(); if (now - last < 120) return; // one buzz per moment, never a rattle
    last = now;
    navigator.vibrate(PATTERN[kind]);
  } catch { /* ignore */ }
}
