import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useStore } from '../../../src/store';
import { seed } from '../../../src/seed';
import { MISSED_PENALTY } from '../../../src/lib/xp';

// Wednesday 2 Dec 2026, 10:00 local. Settled through Tuesday 1 Dec.
const NOW = new Date(2026, 11, 2, 10, 0);
const refs = () => useStore.getState().xp.map((e) => e.ref);
const xpOf = (ref: string) => useStore.getState().xp.find((e) => e.ref === ref)?.amount;

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(NOW);
  useStore.setState({ ...seed(), xp: [], habitLogs: [], wake: [], tasks: [], settledThrough: '2026-12-01', holdSettle: false } as never);
});
afterEach(() => { vi.useRealTimers(); });

describe('fixing a past day (logHabit)', () => {
  it('logging a settled missed day removes its penalty; clearing it again brings the penalty back', () => {
    useStore.setState({ settledThrough: '2026-11-30' } as never);
    useStore.getState().settle(); // settles Tue 1 Dec
    expect(useStore.getState().settledThrough).toBe('2026-12-01');
    expect(xpOf('miss:meditate:2026-12-01')).toBe(-MISSED_PENALTY);
    useStore.getState().logHabit('meditate', '2026-12-01', 'full');
    expect(refs()).not.toContain('miss:meditate:2026-12-01');
    expect(xpOf('habit:meditate:2026-12-01')).toBe(20);
    useStore.getState().logHabit('meditate', '2026-12-01', null);
    expect(xpOf('miss:meditate:2026-12-01')).toBe(-MISSED_PENALTY);
    expect(refs()).not.toContain('habit:meditate:2026-12-01');
    expect(refs().filter((r) => r === 'miss:meditate:2026-12-01')).toHaveLength(1);
  });
  it('clearing today never adds a penalty (today is not settled yet)', () => {
    useStore.getState().logHabit('meditate', '2026-12-02', 'full');
    useStore.getState().logHabit('meditate', '2026-12-02', null);
    expect(useStore.getState().xp).toEqual([]);
  });
  it('a weekly habit changed inside a settled week updates that week\'s shortfall', () => {
    // week Mon 23 - Sun 29 Nov, gym 4 per week, 1 logged: short by 3
    useStore.setState({ settledThrough: '2026-11-29' } as never);
    useStore.getState().logHabit('gym', '2026-11-24', 'full');
    expect(xpOf('miss:gym:wk:2026-11-29')).toBe(-MISSED_PENALTY * 3);
    useStore.getState().logHabit('gym', '2026-11-26', 'min');
    expect(xpOf('miss:gym:wk:2026-11-29')).toBe(-MISSED_PENALTY * 2);
    useStore.getState().logHabit('gym', '2026-11-27', 'full');
    useStore.getState().logHabit('gym', '2026-11-28', 'full');
    expect(refs()).not.toContain('miss:gym:wk:2026-11-29');
    useStore.getState().logHabit('gym', '2026-11-28', null);
    expect(xpOf('miss:gym:wk:2026-11-29')).toBe(-MISSED_PENALTY);
  });
});

describe('autoHabit', () => {
  it('only ever upgrades', () => {
    const s = () => useStore.getState();
    expect(s().autoHabit('journal', '2026-12-02', 'min')).toBe(true);
    expect(s().autoHabit('journal', '2026-12-02', 'min')).toBe(false);
    expect(s().autoHabit('journal', '2026-12-02', 'full')).toBe(true);
    expect(s().autoHabit('journal', '2026-12-02', 'min')).toBe(false);
    expect(s().habitLogs.find((l) => l.habitId === 'journal')?.level).toBe('full');
    expect(s().autoHabit('no-such-habit', '2026-12-02', 'min')).toBe(false);
  });
});

describe('tapWake with a time', () => {
  it('logs the given time, corrects it, never later than now, and clearWake removes it with its XP', () => {
    const s = () => useStore.getState();
    s().tapWake('07:05');
    expect(s().wake).toEqual([{ date: '2026-12-02', time: '07:05' }]);
    expect(xpOf('wake:2026-12-02')).toBe(15);
    s().tapWake('08:30'); // correction: late
    expect(s().wake).toEqual([{ date: '2026-12-02', time: '08:30' }]);
    expect(xpOf('wake:2026-12-02')).toBe(5);
    expect(refs().filter((r) => r === 'wake:2026-12-02')).toHaveLength(1);
    s().tapWake(); // a plain tap does not overwrite
    expect(s().wake[0].time).toBe('08:30');
    s().tapWake('23:00'); // in the future: clamped to now
    expect(s().wake[0].time).toBe('10:00');
    s().clearWake();
    expect(s().wake).toEqual([]); expect(refs()).not.toContain('wake:2026-12-02');
  });
});

describe('toggleTask', () => {
  it('returns the next occurrence it spawned for a recurring task', () => {
    useStore.setState({ tasks: [{ id: 't', title: 'Pay rent', done: false, context: 'personal', tags: [], effort: 1, stat: 'discipline', date: '2026-12-02', recurrence: { every: 'week', interval: 1 } }] } as never);
    const spawned = useStore.getState().toggleTask('t');
    expect(spawned).toBeTruthy();
    expect(useStore.getState().tasks.find((x) => x.id === spawned)?.date).toBe('2026-12-09');
    expect(useStore.getState().toggleTask('t')).toBeUndefined(); // reopening spawns nothing
  });
});
