import { describe, it, expect } from 'vitest';
import { BALANCE_BONUS, balancedDays, overallInfo, xpForLevel, xpForOverallLevel, xpToReach } from '../../src/lib/xp';
import { nextStatUnlock } from '../../src/components/StatsSheet';
import type { XPEvent } from '../../src/types';

let n = 0;
const ev = (date: string, stat: XPEvent['stat'], amount: number): XPEvent => ({ id: `e${n++}`, date, stat, amount, reason: 'x' });

describe('overall level', () => {
  it('costs 1.5x the stat curve and still gets harder each level', () => {
    expect(xpForOverallLevel(1)).toBe(150);
    expect(xpForOverallLevel(2)).toBe(Math.round(xpForLevel(2) * 1.5));
    expect(xpForOverallLevel(3)).toBeGreaterThan(xpForOverallLevel(2));
  });
  it('four stats under 100 each no longer make level 2 on their own', () => {
    const o = overallInfo([ev('2026-12-02', 'body', 75), ev('2026-12-03', 'mind', 15), ev('2026-12-04', 'skill', 45), ev('2026-12-05', 'discipline', 14)]);
    expect(o.level).toBe(1); // 149 < 150
    expect(o.into).toBe(149);
  });
  it('adds +7 for each day with XP in all four stats', () => {
    const day = ['body', 'mind', 'skill', 'discipline'].map((s) => ev('2026-12-02', s as XPEvent['stat'], 10));
    const o = overallInfo([...day, ev('2026-12-03', 'body', 10)]);
    expect(o.bonusDays).toBe(1);
    expect(o.total).toBe(50 + BALANCE_BONUS);
  });
  it('a stat whose day nets to zero or less does not make the day balanced', () => {
    const day = ['body', 'mind', 'skill'].map((s) => ev('2026-12-02', s as XPEvent['stat'], 10));
    expect(balancedDays([...day, ev('2026-12-02', 'discipline', 8), ev('2026-12-02', 'discipline', -8)])).toEqual([]);
  });
  it('soft cap: XP of a stat far ahead of the weakest counts half beyond the line', () => {
    const o = overallInfo([ev('2026-12-02', 'body', 1000)]); // weakest level 1 -> line = XP to reach level 3
    const line = xpToReach(3);
    expect(o.capLine).toBe(line);
    expect(o.capped).toEqual(['body']);
    expect(o.counted.body).toBe(line + (1000 - line) / 2);
    expect(o.stats.body).toBe(1000); // the stat itself is untouched
    expect(o.lagging).toBe(true);
    expect(o.balance).toBeCloseTo(0.25);
  });
  it('even stats: balance 100%, nothing capped, nothing lagging', () => {
    const o = overallInfo(['body', 'mind', 'skill', 'discipline'].map((s, i) => ev(`2026-12-0${i + 2}`, s as XPEvent['stat'], 50)));
    expect(o).toMatchObject({ balance: 1, capped: [], lagging: false });
  });
});

describe('next unlock per stat', () => {
  it('names the next tier and is null at the top', () => {
    expect(nextStatUnlock('mind', 1)).toMatch(/^Level 2: /);
    expect(nextStatUnlock('body', 1)).toMatch(/^Level 3: /);
    expect(nextStatUnlock('skill', 9)).toBeNull();
  });
});
