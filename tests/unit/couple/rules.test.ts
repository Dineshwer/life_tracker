import { describe, it, expect } from 'vitest';
import type { Habit, HabitLog } from '../../../src/types';
import { dayResult, duoStreak, duelScore, combos, coupleLevel, type Person } from '../../../src/couple/rules';

// Week of Mon 7 Dec 2026 .. Sun 13 Dec 2026
const daily = (id: string, mustDo = false): Habit => ({ id, name: id, stat: 'mind', xp: 10, cadence: { type: 'daily' }, ...(mustDo ? { mustDo } : {}) });
const weekly = (id: string, perWeek: number, mustDo = false): Habit => ({ id, name: id, stat: 'body', xp: 30, cadence: { type: 'weekly', perWeek }, ...(mustDo ? { mustDo } : {}) });
const log = (habitId: string, date: string, level: 'full' | 'min' = 'full'): HabitLog => ({ id: `${habitId}:${date}`, habitId, date, level });
const person = (id: string, habits: Habit[], habitLogs: HabitLog[]): Person => ({ id, name: id, habits, habitLogs, xp: [] });

describe('dayResult', () => {
  const H = [daily('rehab', true), daily('a'), daily('b'), daily('c'), daily('d')];
  it('good = every must-do done; amazing = good and at least 80%', () => {
    expect(dayResult(H, [log('a', '2026-12-07'), log('b', '2026-12-07'), log('c', '2026-12-07'), log('d', '2026-12-07')], '2026-12-07').kind).toBe('none'); // must-do missing
    expect(dayResult(H, [log('rehab', '2026-12-07', 'min')], '2026-12-07').kind).toBe('good');
    expect(dayResult(H, ['rehab', 'a', 'b', 'c'].map((h) => log(h, '2026-12-07')), '2026-12-07')).toMatchObject({ kind: 'amazing', pct: 0.8 });
  });
  it('no must-dos: good needs at least half', () => {
    const N = [daily('a'), daily('b'), daily('c'), daily('d')];
    expect(dayResult(N, [log('a', '2026-12-07')], '2026-12-07').kind).toBe('none');
    expect(dayResult(N, [log('a', '2026-12-07'), log('b', '2026-12-07')], '2026-12-07').kind).toBe('good');
  });
  it('weekly must-do does not break a rest day while the week can still reach its target', () => {
    const G = [weekly('gym', 3, true), daily('a')];
    expect(dayResult(G, [log('a', '2026-12-07')], '2026-12-07').kind).not.toBe('none'); // Monday: 3 needed, 6 days left
    // Friday with 0 done: 3 still needed, 2 days left -> not reachable
    expect(dayResult(G, [log('a', '2026-12-11')], '2026-12-11').kind).toBe('none');
    // Friday after 2 sessions: 1 needed, 2 days left -> fine
    expect(dayResult(G, [log('gym', '2026-12-07'), log('gym', '2026-12-09'), log('a', '2026-12-11')], '2026-12-11').kind).not.toBe('none');
  });
  it('archived habits and a day with nothing due are never good', () => {
    expect(dayResult([{ ...daily('x', true), archived: true }], [], '2026-12-07').kind).toBe('none');
  });
});

describe('duoStreak', () => {
  const H = [daily('m', true)];
  const days = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `2026-12-${String(from + i).padStart(2, '0')}`);
  it('counts days both were good, 1.5 points when both amazing, today never breaks it', () => {
    const A = person('A', H, days(7, 9).map((d) => log('m', d)));
    const B = person('B', [daily('m', true), daily('n')], days(7, 9).map((d) => log('m', d)).concat([log('n', '2026-12-08')]));
    const r = duoStreak(A, B, '2026-12-07', '2026-12-10');
    expect(r.streak).toBe(3);
    expect(r.today?.state).toBe('pending');
    // day 8: A 100% amazing, B 100% amazing -> 1.5; days 7 and 9: B 50% good -> 1
    expect(r.points).toBe(3.5);
  });
  it('a missed day uses that person\'s weekly freeze, the second miss in a week breaks the streak', () => {
    const A = person('A', H, days(7, 12).map((d) => log('m', d)));
    const B = person('B', H, days(7, 12).filter((d) => d !== '2026-12-09' && d !== '2026-12-11').map((d) => log('m', d)));
    const r = duoStreak(A, B, '2026-12-07', '2026-12-13');
    expect(r.days.find((d) => d.date === '2026-12-09')).toMatchObject({ state: 'saved', partnerSaved: 'freeze' });
    expect(r.days.find((d) => d.date === '2026-12-11')).toMatchObject({ state: 'broken' });
    expect(r.streak).toBe(1); // day 12 after the break
    expect(r.best).toBe(3); // a frozen day keeps the streak alive but does not add to it
    expect(r.freezesLeft.partner).toBe(0);
  });
  it('a rescue saves a day even without a freeze', () => {
    const A = person('A', H, days(7, 12).map((d) => log('m', d)));
    const B = person('B', H, days(7, 12).filter((d) => d !== '2026-12-09' && d !== '2026-12-11').map((d) => log('m', d)));
    const r = duoStreak(A, B, '2026-12-07', '2026-12-13', [{ date: '2026-12-11', for: 'B', by: 'A' }]);
    expect(r.days.find((d) => d.date === '2026-12-11')).toMatchObject({ state: 'saved', partnerSaved: 'rescue' });
    expect(r.streak).toBe(4);
  });
});

describe('duelScore', () => {
  it('points race: amazing 2, good 1, freeze used -1', () => {
    const A = person('A', [daily('m', true)], [log('m', '2026-12-07'), log('m', '2026-12-08')]);
    const B = person('B', [daily('m', true), daily('x')], [log('m', '2026-12-07'), log('x', '2026-12-08')]);
    const duo = duoStreak(A, B, '2026-12-07', '2026-12-09');
    const s = duelScore('points', A, B, '2026-12-07', '2026-12-09', duo);
    expect(s).toMatchObject({ me: 4, partner: 1 - 1, leader: 'me' }); // B: day 7 good (50%) = 1, day 8 missed must-do (freeze, -1)
  });
  it('best of 7 compares each person to their own habits', () => {
    const A = person('A', [daily('a'), daily('b')], [log('a', '2026-12-07')]);
    const B = person('B', [daily('a')], [log('a', '2026-12-07')]);
    expect(duelScore('best7', A, B, '2026-12-07', '2026-12-07')).toMatchObject({ me: 0, partner: 1, leader: 'partner' });
  });
});

describe('combos and couple level', () => {
  it('same habit by id or by name without the bracketed amount', () => {
    const A = person('A', [{ ...daily('gym'), name: 'Gym (full session)' }, daily('read')], [log('gym', '2026-12-07'), log('read', '2026-12-07')]);
    const B = person('B', [{ ...daily('g2'), name: 'Gym' }], [log('g2', '2026-12-07')]);
    expect(combos(A, B, ['2026-12-07']).map((c) => c.key)).toEqual(['gym']);
  });
  it('couple level uses a doubled curve', () => {
    expect(coupleLevel(0)).toMatchObject({ level: 1 });
    expect(coupleLevel(199).level).toBe(1);
    expect(coupleLevel(200).level).toBe(2);
  });
});
