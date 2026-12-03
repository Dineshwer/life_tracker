import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useStore } from '../../../src/store';
import { seed } from '../../../src/seed';
import { MISSED_PENALTY } from '../../../src/lib/xp';
import { reconcileMisses, scheduleMissReconcile } from '../../../src/lib/missReconcile';
import type { HabitLog, XPEvent } from '../../../src/types';

const habits = seed().habits;
const miss = (habit: string, date: string, amount = -MISSED_PENALTY): XPEvent => ({ id: `x:miss:${habit}:${date}`, date, stat: 'mind', amount, reason: `Missed: ${habit}`, ref: `miss:${habit}:${date}` });
const wk = (habit: string, sun: string, amount: number): XPEvent => ({ id: `x:miss:${habit}:wk:${sun}`, date: sun, stat: 'body', amount, reason: `Short this week: ${habit}`, ref: `miss:${habit}:wk:${sun}` });
const log = (habitId: string, date: string): HabitLog => ({ id: `hl:${habitId}:${date}`, habitId, date, level: 'min' });

describe('reconcileMisses (pure)', () => {
  it('the live case of 2026-12-02: a penalty for a logged day is removed, the log XP stays', () => {
    const gain: XPEvent = { id: 'x:habit:read:2026-12-02', date: '2026-12-02', stat: 'mind', amount: 8, reason: 'Reading (20 pages) (minimum)', ref: 'habit:read:2026-12-02' };
    const out = reconcileMisses(habits, [log('read', '2026-12-02')], [gain, miss('read', '2026-12-02')]);
    expect(out).toEqual([gain]);
  });
  it('leaves real misses, other habits and other days alone; null when nothing changes', () => {
    const xp = [miss('read', '2026-12-01'), miss('meditate', '2026-12-02')];
    expect(reconcileMisses(habits, [log('read', '2026-12-02')], xp)).toBeNull();
    expect(reconcileMisses(habits, [], [])).toBeNull();
  });
  it('weekly: the shortfall shrinks with late logs and disappears when the target is met', () => {
    // gym = 4 per week; week Mon 23 Nov .. Sun 29 Nov; settled with 1 done = 3 short
    const pen = wk('gym', '2026-11-29', -3 * MISSED_PENALTY);
    const two = [log('gym', '2026-11-23'), log('gym', '2026-11-25')];
    expect(reconcileMisses(habits, two, [pen])).toEqual([{ ...pen, amount: -2 * MISSED_PENALTY }]);
    const four = [...two, log('gym', '2026-11-27'), log('gym', '2026-11-29')];
    expect(reconcileMisses(habits, four, [pen])).toEqual([]);
    // a log from another week does not count
    expect(reconcileMisses(habits, [log('gym', '2026-11-30')], [pen])).toBeNull();
  });
  it('habit ids with colons still match', () => {
    const h = [{ ...habits[0], id: 'a:b' }];
    expect(reconcileMisses(h, [log('a:b', '2026-12-02')], [miss('a:b', '2026-12-02')])).toEqual([]);
  });
});

describe('scheduleMissReconcile (store)', () => {
  let stop: () => void = () => {};
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 3, 7, 0));
    useStore.setState({ ...seed(), xp: [], habitLogs: [], settledThrough: '2026-12-01', holdSettle: false } as never);
  });
  afterEach(() => { stop(); vi.useRealTimers(); });

  it('a device that settled before pulling the log takes the penalty back when the log arrives by sync', () => {
    stop = scheduleMissReconcile();
    useStore.getState().settle();                                     // phone opens at 07:00 without the laptop's log
    const has = () => useStore.getState().xp.some((e) => e.ref === 'miss:read:2026-12-02');
    expect(has()).toBe(true);
    // the sync engine writes the pulled rows straight into the store
    const s = useStore.getState();
    useStore.setState({ habitLogs: [...s.habitLogs, log('read', '2026-12-02')],
      xp: [...s.xp, { id: 'x:habit:read:2026-12-02', date: '2026-12-02', stat: 'mind', amount: 8, reason: 'Reading (20 pages) (minimum)', ref: 'habit:read:2026-12-02' }] });
    expect(has()).toBe(false);
    expect(useStore.getState().xp.some((e) => e.ref === 'habit:read:2026-12-02')).toBe(true);
    // other days' real misses are kept
    expect(useStore.getState().xp.some((e) => e.ref === 'miss:meditate:2026-12-02')).toBe(true);
  });
});
