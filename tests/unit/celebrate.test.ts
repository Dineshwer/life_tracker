import { describe, it, expect } from 'vitest';
import type { Habit, HabitLog, Rejection, Workout, XPEvent } from '../../src/types';
import { bestSets, diff, duoWins, looksLikePull, sampleWin, snapshot, type SnapInput } from '../../src/components/celebrate/detect';

const T = '2026-12-17'; // a Thursday
const daily = (id: string): Habit => ({ id, name: id, stat: 'mind', xp: 10, cadence: { type: 'daily' } });
const log = (habitId: string, date = T): HabitLog => ({ id: `${habitId}:${date}`, habitId, date, level: 'full' });
const xp = (n: number, amount = 10): XPEvent[] => Array.from({ length: n }, (_, i) => ({ id: `x${i}-${amount}`, date: T, stat: (['body', 'mind', 'skill', 'discipline'] as const)[i % 4], amount, reason: 'x' }));
const rej = (n: number): Rejection[] => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, date: T, createdAt: `${T}T10:00:00Z`, what: 'ask' }));
const wo = (id: string, sets: [string, number, number, 'kg' | 'bw' | 'sec'][]): Workout => ({ id, date: T, name: 'Gym', sets: sets.map(([exercise, reps, weight, unit], i) => ({ id: `${id}-${i}`, exercise, reps, weight, unit })) });
const base = (o: Partial<SnapInput> = {}): SnapInput => ({ habits: [daily('a'), daily('b')], habitLogs: [], xp: [], rejections: [], workouts: [], rewards: [], ...o });

describe('celebration detection', () => {
  it('all habits done fires once the last due habit is logged, not before', () => {
    const a = snapshot(base({ habitLogs: [log('a')] }), T);
    expect(a.allDone).toBeNull();
    const b = snapshot(base({ habitLogs: [log('a'), log('b')] }), T);
    expect(b.allDone).toBe(T);
    expect(diff(a, b).map((w) => w.key)).toEqual([`allhabits:${T}`]);
    expect(diff(b, b)).toEqual([]);
  });

  it('no habits due = never "all done"', () => {
    expect(snapshot(base({ habits: [] }), T).allDone).toBeNull();
  });

  it('level up is a big win with the new level', () => {
    const a = snapshot(base({ xp: xp(4) }), T);
    const b = snapshot(base({ xp: [...xp(4), ...xp(4, 60)] }), T);
    expect(b.level).toBeGreaterThan(a.level);
    const w = diff(a, b).find((x) => x.kind === 'levelup')!;
    expect(w).toMatchObject({ big: true, value: String(b.level), key: `lvl:${b.level}` });
  });

  it('rejections: every 10 is small, every 100 is big (and replaces the 10)', () => {
    const w10 = diff(snapshot(base({ rejections: rej(9) }), T), snapshot(base({ rejections: rej(10) }), T));
    expect(w10).toMatchObject([{ kind: 'rej10', big: false, key: 'rej:10' }]);
    const w100 = diff(snapshot(base({ rejections: rej(99) }), T), snapshot(base({ rejections: rej(100) }), T));
    expect(w100).toMatchObject([{ kind: 'rej100', big: true, key: 'rej:100' }]);
    expect(diff(snapshot(base({ rejections: rej(11) }), T), snapshot(base({ rejections: rej(12) }), T))).toEqual([]);
  });

  it('gym PR: heavier, or same weight more reps; a first-ever exercise is not a record', () => {
    const w1 = wo('w1', [['Bench', 5, 50, 'kg'], ['Pull-up', 6, 0, 'bw']]);
    const a = snapshot(base({ workouts: [w1] }), T);
    const heavier = snapshot(base({ workouts: [w1, wo('w2', [['bench', 3, 55, 'kg']])] }), T);
    expect(diff(a, heavier)).toMatchObject([{ kind: 'pr', line: 'Bench: 55 kg × 3' }]);
    const moreReps = snapshot(base({ workouts: [w1, wo('w2', [['Bench', 6, 50, 'kg'], ['Pull-up', 8, 0, 'bw']])] }), T);
    expect(diff(a, moreReps).map((w) => w.line)).toEqual(['Bench: 50 kg × 6', 'Pull-up: 8 reps']);
    const lighter = snapshot(base({ workouts: [w1, wo('w2', [['Bench', 10, 40, 'kg'], ['Squat', 5, 80, 'kg']])] }), T);
    expect(diff(a, lighter)).toEqual([]);
    expect(Object.keys(bestSets([w1]))).toEqual(['bench|kg', 'pull-up|bw']);
  });

  it('reward unlocked when XP reaches its cost, not once claimed', () => {
    const rw = [{ id: 'r1', title: 'Headphones', cost: 50 }];
    const a = snapshot(base({ xp: xp(4), rewards: rw }), T);
    const b = snapshot(base({ xp: xp(6), rewards: rw }), T);
    expect(diff(a, b, { rewardTitle: () => 'Headphones' })).toMatchObject([{ kind: 'reward', line: 'Headphones' }]);
    const claimed = snapshot(base({ xp: xp(6), rewards: [{ ...rw[0], claimedAt: 'x' }] }), T);
    expect(claimed.unlocked).toEqual([]);
  });

  it('partner wins: named, small, keyed by partner, no rewards', () => {
    const a = snapshot(base({ xp: xp(4) }), T);
    const b = snapshot(base({ xp: [...xp(4), ...xp(4, 60)], habitLogs: [log('a'), log('b')] }), T);
    const ws = diff(a, b, { who: 'Keneisha', id: 'p1' });
    expect(ws.map((w) => w.kind).sort()).toEqual(['allhabits', 'levelup']);
    expect(ws.every((w) => !w.big && w.who === 'Keneisha' && w.key.startsWith('p:p1:'))).toBe(true);
    expect(ws.find((w) => w.kind === 'levelup')!.title).toBe('Keneisha levelled up');
  });

  it('a sync pull (many records, or a big level jump) is recognised', () => {
    const a = snapshot(base(), T);
    expect(looksLikePull(a, snapshot(base({ habitLogs: [log('a')], xp: xp(1) }), T))).toBe(false);
    expect(looksLikePull(a, snapshot(base({ xp: xp(40) }), T))).toBe(true);
  });

  it('duo milestones: crossing one fires, the highest crossed wins', () => {
    expect(duoWins(6, 7, 'c1', 'K')).toMatchObject([{ key: 'duo:c1:7', big: true, value: '7' }]);
    expect(duoWins(7, 8, 'c1', 'K')).toEqual([]);
    expect(duoWins(0, 15, 'c1', 'K')).toMatchObject([{ value: '14' }]);
    expect(duoWins(10, 0, 'c1', 'K')).toEqual([]);
  });

  it('QA samples exist for every kind', () => {
    for (const k of ['levelup', 'allhabits', 'pr', 'rej10', 'rej100', 'reward', 'duo', 'partner']) expect(sampleWin(k)).not.toBeNull();
    expect(sampleWin('nope')).toBeNull();
  });
});
