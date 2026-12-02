import { describe, it, expect } from 'vitest';
import { sumByStat, overallXP } from '../../src/lib/xp';
import type { XPEvent } from '../../src/types';

const ev = (date: string, amount: number, stat: XPEvent['stat'] = 'mind'): XPEvent => ({ id: `${date}${amount}${Math.random()}`, date, stat, amount, reason: 'x' });

describe('XP never goes below 0', () => {
  it('penalties stop at 0 and later XP counts in full', () => {
    const s = sumByStat([ev('2026-11-01', -200), ev('2026-12-01', 30)]);
    expect(s.mind).toBe(30); // not 0 (old behaviour: -170 floored at the end)
  });
  it('a day counts its gains before its penalties', () => {
    expect(sumByStat([ev('2026-12-01', -8), ev('2026-12-01', 20)]).mind).toBe(12);
  });
  it('order of the input does not matter, and stats are independent', () => {
    const list = [ev('2026-12-02', 10, 'body'), ev('2026-12-01', -50, 'body'), ev('2026-12-01', 40, 'skill')];
    expect(sumByStat(list)).toEqual(sumByStat([...list].reverse()));
    expect(sumByStat(list)).toMatchObject({ body: 10, skill: 40 });
    expect(overallXP(list)).toBe(50);
  });
});
