import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useStore } from '../../src/store';
import { playSound, setSoundsOn, SOUNDS_KEY } from '../../src/lib/sound';

const kv = () => useStore.getState().kv.find((k) => k.id === SOUNDS_KEY)?.value;
const on = () => kv() === 'on';

describe('soft sounds', () => {
  beforeEach(() => useStore.setState({ kv: [] }));
  afterEach(() => vi.unstubAllGlobals());

  it('are off by default', () => {
    expect(on()).toBe(false);
  });

  it('never throw, on or off, without an AudioContext', () => {
    for (const n of ['tap', 'tick', 'success', 'big', 'cheer'] as const) expect(() => playSound(n)).not.toThrow();
    setSoundsOn(true);
    for (const n of ['tap', 'tick', 'success', 'big', 'cheer'] as const) expect(() => playSound(n)).not.toThrow();
  });

  it('toggling persists in the synced kv', () => {
    setSoundsOn(true); expect(kv()).toBe('on');
    setSoundsOn(false); expect(kv()).toBe('off'); expect(on()).toBe(false);
  });

  it('play notes only when on', () => {
    let made = 0;
    class FakeCtx {
      state = 'running'; currentTime = 0; destination = {};
      createOscillator() { made++; return { type: '', frequency: { setValueAtTime() {} }, connect: (g: unknown) => g, start() {}, stop() {} }; }
      createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (d: unknown) => d }; }
      resume() { return Promise.resolve(); }
    }
    vi.stubGlobal('window', { AudioContext: FakeCtx });
    playSound('success'); expect(made).toBe(0);
    setSoundsOn(true); // plays a preview
    expect(made).toBe(2);
    playSound('big'); expect(made).toBe(6);
    playSound('tick'); expect(made).toBe(6); // skipped right after a richer sound
  });
});
