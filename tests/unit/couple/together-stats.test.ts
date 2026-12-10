import { describe, it, expect } from 'vitest';
import type { Habit, HabitLog } from '../../../src/types';
import { duoStreak, type Person } from '../../../src/couple/rules';
import { badgeCounts, challengeProgress, completedWeeks, drawIdea, duelsWon, rescueState, rewardState, yearInReview, type CoupleData } from '../../../src/pages/together/stats';

// Week of Mon 7 Dec 2026 .. Sun 13 Dec 2026; "today" is Thu 10 Dec 2026
const T = '2026-12-10';
const daily = (id: string): Habit => ({ id, name: id, stat: 'mind', xp: 10, cadence: { type: 'daily' }, mustDo: true });
const log = (habitId: string, date: string): HabitLog => ({ id: `${habitId}:${date}`, habitId, date, level: 'full' });
const days = (from: string, to: string) => { const out: string[] = []; for (let d = new Date(`${from}T12:00:00`); d <= new Date(`${to}T12:00:00`); d.setDate(d.getDate() + 1)) out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); return out; };
const person = (id: string, dates: string[]): Person => ({ id, name: id, habits: [daily('a')], habitLogs: dates.map((d) => log('a', d)), xp: [] });
const row = <T,>(id: string, data: T, updated_at?: string) => ({ id, data, updated_at });

describe('rewardState', () => {
  it('locked below the points, unlocked at or above (or once recorded), claimed wins', () => {
    expect(rewardState({ title: 'x', at: 3 }, 2)).toBe('locked');
    expect(rewardState({ title: 'x', at: 3 }, 3)).toBe('unlocked');
    expect(rewardState({ title: 'x', at: 3, unlockedAt: '2026-12-01' }, 0)).toBe('unlocked');
    expect(rewardState({ title: 'x', at: 3, claimedAt: '2026-12-02' }, 0)).toBe('claimed');
  });
});

describe('completedWeeks / duelsWon', () => {
  it('lists Monday-weeks from the week of linking up to last week', () => {
    expect(completedWeeks('2026-11-25', T)).toEqual(['2026-11-23', '2026-11-30']);
    expect(completedWeeks('2026-12-08', T)).toEqual([]);
  });
  it('counts a completed week for whoever led it', () => {
    const me = person('me', days('2026-11-30', T));            // every day good
    const p = person('p', days('2026-11-30', '2026-12-03'));   // good Mon-Thu only
    const duo = duoStreak(me, p, '2026-11-30', T);
    expect(duelsWon(me, p, '2026-11-30', T, duo, () => 'goodDays')).toEqual({ me: 1, partner: 0 });
    expect(duelsWon(me, p, '2026-11-30', T, duo, () => 'goodDays', '2025')).toEqual({ me: 0, partner: 0 });
  });
});

describe('challengeProgress', () => {
  const ch = { title: 'No junk', days: 7, start: '2026-12-08', createdBy: 'me' };
  const k = (date: string, user: string, challengeId = 'c1') => ({ challengeId, date, user });
  it('counts each person once per day inside the window, and knows today', () => {
    const p = challengeProgress(ch, 'c1', [k('2026-12-08', 'me'), k('2026-12-08', 'me'), k('2026-12-10', 'me'), k('2026-12-09', 'p'), k('2026-12-07', 'p'), k('2026-12-10', 'p', 'other')], 'me', 'p', T);
    expect(p).toMatchObject({ end: '2026-12-14', dayIndex: 3, mine: 2, theirs: 1, finished: false, checkedToday: { me: true, partner: false } });
  });
  it('is finished after its last day, or when both checked in every day', () => {
    expect(challengeProgress(ch, 'c1', [], 'me', 'p', '2026-12-15').finished).toBe(true);
    const all = days('2026-12-08', '2026-12-14').flatMap((d) => [k(d, 'me'), k(d, 'p')]);
    expect(challengeProgress(ch, 'c1', all, 'me', 'p', T).finished).toBe(true);
  });
});

describe('rescueState', () => {
  const partnerMissed = person('p', ['2026-12-08']); // missed the 9th
  it('shows when the partner missed yesterday and I have not rescued this month', () => {
    expect(rescueState(partnerMissed, 'me', '2026-12-01', T, [])).toMatchObject({ show: true, date: '2026-12-09' });
  });
  it('hides when they did not miss, before linking, when already carried, or after my monthly rescue', () => {
    expect(rescueState(person('p', ['2026-12-09']), 'me', '2026-12-01', T, []).show).toBe(false);
    expect(rescueState(partnerMissed, 'me', '2026-12-10', T, []).show).toBe(false);
    expect(rescueState(partnerMissed, 'me', '2026-12-01', T, [row('2026-12-09:p', { date: '2026-12-09', for: 'p', by: 'me' })]).show).toBe(false);
    expect(rescueState(partnerMissed, 'me', '2026-12-01', T, [row('2026-12-03:p', { date: '2026-12-03', for: 'p', by: 'me' }, '2026-12-04T09:00:00')]).show).toBe(false);
    // last month's rescue does not count
    expect(rescueState(partnerMissed, 'me', '2026-11-01', T, [row('2026-11-20:p', { date: '2026-11-20', for: 'p', by: 'me' }, '2026-11-21T09:00:00')]).show).toBe(true);
  });
});

describe('drawIdea', () => {
  const ideas = [row('a', { text: 'A', addedBy: 'me', drawnAt: 'x' }), row('b', { text: 'B', addedBy: 'me' }), row('c', { text: 'C', addedBy: 'p' })];
  it('only draws undrawn ideas', () => {
    expect(drawIdea(ideas, () => 0)?.id).toBe('b');
    expect(drawIdea(ideas, () => 0.99)?.id).toBe('c');
    expect(drawIdea([ideas[0]])).toBeNull();
  });
});

describe('badgeCounts / yearInReview', () => {
  const me = person('me', days('2026-12-01', T));
  const p = person('p', days('2026-12-01', T));
  const duo = duoStreak(me, p, '2026-12-01', T);
  const data: CoupleData = {
    rewards: [row('r1', { title: 'x', at: 3, claimedAt: '2026-12-05T10:00:00Z' }), row('r2', { title: 'y', at: 7 })],
    cheers: [row('c1', { from: 'me', to: 'p', text: 'go', at: '2026-12-03T10:00:00Z' }), row('c2', { from: 'p', to: 'me', text: 'go', at: '2026-12-04T10:00:00Z' })],
    gratitude: [row('2026-12-09:me', { from: 'me', to: 'p', date: '2026-12-09', text: 'thanks' })],
    challenges: [row('ch', { title: 'z', days: 7, start: '2026-12-01', createdBy: 'me' })],
    checks: [],
    quests: [row('q1', { title: 'q', for: 'me', by: 'p', done: true }), row('q2', { title: 'q', for: 'p', by: 'me', done: true })],
  };
  it('counts from the data, per person where it matters', () => {
    expect(badgeCounts(data, duo, me, p, '2026-12-01', T, () => 'points')).toEqual({
      best: 10, amazingTogether: 10, cheersSent: 1, duelsWon: 0, rewardsClaimed: 1, notes: 1, challengesDone: 1, questsDone: 1, days: 10,
    });
  });
  it('summarises the year', () => {
    expect(yearInReview(data, duo, me, p, '2026-12-01', T, () => 'points')).toMatchObject({
      year: '2026', daysLinked: 10, best: 10, goodTogether: 10, amazingTogether: 10, rewardsClaimed: 1, challengesDone: 1, cheers: 2, notes: 1, duels: { me: 0, partner: 0 },
    });
  });
});
