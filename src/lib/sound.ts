import { useStore } from '../store';

/* Soft sounds, off by default (Settings → Sounds; per person, synced kv 'ledger-sounds').
   Synthesised with WebAudio: short, quiet sine/triangle notes with a fast attack and an exponential fade. No audio files.
   playSound never throws and does nothing when sounds are off, the page is hidden, or the browser has no AudioContext. */

export type SoundName = 'tap' | 'tick' | 'success' | 'big' | 'cheer';
export const SOUNDS_KEY = 'ledger-sounds';

const isOn = (kv: { id: string; value: string }[]) => kv.find((k) => k.id === SOUNDS_KEY)?.value === 'on';
export function useSoundsOn(): boolean { return useStore((s) => isOn(s.kv)); }
export function setSoundsOn(v: boolean): void {
  useStore.getState().setKV(SOUNDS_KEY, v ? 'on' : 'off');
  if (v) playSound('success');
}

type Ctx = AudioContext;
let ctx: Ctx | null = null;
function audio(): Ctx | null {
  if (ctx) return ctx;
  const w = typeof window === 'undefined' ? undefined : (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext });
  const AC = w?.AudioContext ?? w?.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  return ctx;
}

/** One note: frequency (Hz), start offset (s), length (s), peak gain, wave. */
function note(c: Ctx, f: number, at: number, len: number, peak: number, type: OscillatorType = 'sine') {
  const t = c.currentTime + at;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(c.destination);
  o.start(t); o.stop(t + len + 0.02);
}

const PLAY: Record<SoundName, (c: Ctx) => void> = {
  tap: (c) => note(c, 1800, 0, 0.03, 0.03, 'triangle'),
  tick: (c) => note(c, 880, 0, 0.09, 0.06),
  success: (c) => { note(c, 659.25, 0, 0.16, 0.08); note(c, 830.61, 0.09, 0.24, 0.08); }, // E5 → G#5, a rising major third
  big: (c) => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => note(c, f, i * 0.08, i === 3 ? 0.5 : 0.22, 0.1, 'triangle')), // C major arpeggio
  cheer: (c) => [1318.5, 1568, 1975.5, 1568, 2093].forEach((f, i) => note(c, f, i * 0.05, 0.18, 0.05)), // a light sparkle
};

let lastRich = 0; // a quiet tick right after a richer sound (the toast that follows a win) is skipped
export function playSound(name: SoundName): void {
  try {
    if (!isOn(useStore.getState().kv)) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (name === 'tick' || name === 'tap') { if (now - lastRich < 250) return; } else lastRich = now;
    const c = audio(); if (!c) return;
    if (c.state === 'suspended') void c.resume().catch(() => {});
    PLAY[name](c);
  } catch { /* sounds are optional */ }
}
