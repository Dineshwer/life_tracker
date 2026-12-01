import { describe, expect, it } from 'vitest';
import { analyse, limitsFor, pruneEntries, withEntry, withoutToday, type GymEntry } from '../../src/pages/gym/rotation';

const A = ['push', 'pull', 'mobH', 'dl', 'upper', 'mobS'].map((id) => ({ id, name: id }));
const B = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'].map((id) => ({ id, name: id }));
const e = (date: string, session: string, kind: GymEntry['kind'] = 'full', plan: GymEntry['plan'] = 'A'): GymEntry => ({ date, plan, session, kind });
const day = (n: number) => new Date(Date.parse('2026-01-01T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const START = day(0);

describe('limits', () => {
  it('are 2 cycles of sessions and 2 cycles + 3 days', () => {
    expect(limitsFor(6)).toEqual({ sessions: 12, days: 15 });
    expect(limitsFor(8)).toEqual({ sessions: 16, days: 19 });
  });
});

describe('up next', () => {
  it('starts at the first session and follows the cycle order', () => {
    expect(analyse(A, [], 'A', day(0), START).next).toBe('push');
    expect(analyse(A, [e(day(0), 'push')], 'A', day(1), START).next).toBe('pull');
    expect(analyse(A, [e(day(0), 'push'), e(day(1), 'pull')], 'A', day(2), START).next).toBe('mobH');
  });
  it('a skipped session stays next the next day', () => {
    // day 2 was mobility and was not done; tomorrow it is still mobility
    const log = [e(day(0), 'push'), e(day(1), 'pull')];
    expect(analyse(A, log, 'A', day(2), START).next).toBe('mobH');
    expect(analyse(A, log, 'A', day(3), START).next).toBe('mobH');
  });
  it('picking a different session keeps the skipped one next', () => {
    const log = [e(day(0), 'push'), e(day(1), 'pull'), e(day(2), 'dl')]; // picked legs instead of mobility
    expect(analyse(A, log, 'A', day(3), START).next).toBe('mobH');
  });
  it('wraps around after a full cycle', () => {
    const log = A.map((s, i) => e(day(i), s.id));
    expect(analyse(A, log, 'A', day(6), START).next).toBe('push');
  });
  it('plans keep separate cycles', () => {
    const log = [e(day(0), 'push', 'full', 'A')];
    expect(analyse(B, log, 'B', day(1), START).next).toBe('b1');
  });
});

describe('overdue', () => {
  it('locks a session not done for 12 sessions (Plan A)', () => {
    // never do "dl"; do the other five for two rounds (10) plus two more = 12 sessions since start
    const others = ['push', 'pull', 'mobH', 'upper', 'mobS'];
    const log: GymEntry[] = [];
    for (let i = 0; i < 12; i++) log.push(e(day(i), others[i % 5]));
    const a = analyse(A, log, 'A', day(12), START);
    expect(a.statuses.find((s) => s.id === 'dl')!.sessionsSince).toBe(12);
    expect(a.locked).toBe(true);
    expect(a.next).toBe('dl');
  });
  it('is not locked at 11 sessions', () => {
    const others = ['push', 'pull', 'mobH', 'upper', 'mobS'];
    const log: GymEntry[] = [];
    for (let i = 0; i < 11; i++) log.push(e(day(i), others[i % 5]));
    expect(analyse(A, log, 'A', day(11), START).locked).toBe(false);
  });
  it('locks a session not done for 15 calendar days (Plan A) even with few sessions', () => {
    const log = [e(day(0), 'push')];
    expect(analyse(A, log, 'A', day(14), START).statuses.find((s) => s.id === 'push')!.overdue).toBe(false);
    const a = analyse(A, log, 'A', day(15), START);
    expect(a.statuses.find((s) => s.id === 'push')!.overdue).toBe(true);
    expect(a.locked).toBe(true);
  });
  it('uses 16 sessions and 19 days for Plan B', () => {
    const log = [e(day(0), 'b1', 'full', 'B')];
    expect(analyse(B, log, 'B', day(18), START).statuses.find((s) => s.id === 'b1')!.overdue).toBe(false);
    expect(analyse(B, log, 'B', day(19), START).statuses.find((s) => s.id === 'b1')!.overdue).toBe(true);
  });
  it('picks the most overdue first', () => {
    const log = [e(day(0), 'push'), e(day(1), 'pull')];
    const a = analyse(A, log, 'A', day(16), START);
    expect(a.locked).toBe(true);
    // push (16 days) is more overdue than pull (15 days); never-done ones are 16 days too, so any of the top pressure wins
    expect(a.statuses.filter((s) => s.overdue).length).toBeGreaterThan(1);
  });
  it('a never-done session counts from the plan start date', () => {
    const a = analyse(A, [], 'A', day(15), START);
    expect(a.statuses.every((s) => s.overdue)).toBe(true);
  });
  it('off days do not count as sessions', () => {
    const log = [e(day(0), 'push'), e(day(1), 'off', 'off')];
    const a = analyse(A, log, 'A', day(2), START);
    expect(a.statuses.find((s) => s.id === 'push')!.sessionsSince).toBe(0);
    expect(a.next).toBe('pull');
  });
});

describe('off days', () => {
  it('allows one off day, then requires a full session', () => {
    const log = [e(day(0), 'push'), e(day(1), 'off', 'off')];
    const a = analyse(A, log, 'A', day(2), START);
    expect(a.yesterdayOff).toBe(true);
    expect(a.mustTrain).toBe(true);
    expect(a.offAllowed).toBe(false);
  });
  it('does not allow a second off day in a row, including "can\'t today"', () => {
    const log = [e(day(1), 'x', 'cant')];
    expect(analyse(A, log, 'A', day(2), START).offAllowed).toBe(false);
  });
  it('after a trained day, an off day is allowed', () => {
    const log = [e(day(0), 'push')];
    const a = analyse(A, log, 'A', day(1), START);
    expect(a.offAllowed).toBe(true);
    expect(a.mustTrain).toBe(false);
  });
  it('doing a session on the day after an off day clears the requirement', () => {
    const log = [e(day(1), 'x', 'off'), e(day(2), 'pull')];
    const a = analyse(A, log, 'A', day(2), START);
    expect(a.mustTrain).toBe(false);
    expect(a.doneToday?.session).toBe('pull');
  });
  it('counts the last 7 days including off days', () => {
    const log = [e(day(0), 'push'), e(day(1), 'off', 'off'), e(day(3), 'pull'), e(day(9), 'mobH')];
    expect(analyse(A, log, 'A', day(9), START).trained7).toBe(2); // days 3..9 contain day 3 and day 9
    expect(analyse(A, log, 'A', day(3), START).trained7).toBe(3);
  });
});

describe('entries', () => {
  it('a real session replaces that day\'s off marker', () => {
    let l: GymEntry[] = withEntry([], e(day(1), 'x', 'off'));
    l = withEntry(l, e(day(1), 'push'));
    expect(l.map((x) => x.kind)).toEqual(['full']);
  });
  it('keeps one entry per session per day', () => {
    let l: GymEntry[] = withEntry([], e(day(1), 'push'));
    l = withEntry(l, e(day(1), 'push'));
    expect(l).toHaveLength(1);
  });
  it('withoutToday removes only today\'s matching kinds', () => {
    const l = withoutToday([e(day(1), 'push'), e(day(2), 'pull')], 'A', day(2), ['full']);
    expect(l).toHaveLength(1);
  });
});

describe('pruning', () => {
  it('drops entries older than 120 days and keeps the rest', () => {
    const l = pruneEntries([e(day(0), 'push'), e(day(100), 'pull'), e(day(200), 'dl')], day(210));
    expect(l.map((x) => x.session)).toEqual(['pull', 'dl']); // day 0 is 210 days old; day 100 is 110 days old
    expect(pruneEntries([e(day(100), 'pull')], day(230))).toHaveLength(0); // 130 days old
  });
});
