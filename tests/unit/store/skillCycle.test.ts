import { describe, it, expect } from 'vitest';
import { planSkillCycle, skillKey, skillState, SKILL_CYCLE, SKILL_HABIT } from '../../../src/lib/skillCycle';
import type { Habit, HabitLog } from '../../../src/types';

const log = (date: string): HabitLog => ({ id: `hl:${date}`, habitId: SKILL_HABIT, date, level: 'full' });
const kvs = (m: Record<string, string>) => Object.entries(m).map(([d, v]) => ({ id: skillKey(d), value: v }));

describe('skill of the day cycle', () => {
  it('is cyber, draw, cyber, photo', () => expect(SKILL_CYCLE).toEqual(['cyber', 'draw', 'cyber', 'photo']));
  it('starts with cyber and only moves when a day is logged', () => {
    expect(skillState([], [], '2026-12-01').today).toBe('cyber');
    expect(skillState([log('2026-12-01')], [], '2026-12-05').today).toBe('draw'); // missed days do not move it
    const four = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map(log);
    expect(skillState(four.slice(0, 3), [], '2026-12-04').today).toBe('photo');
    expect(skillState(four, [], '2026-12-05').today).toBe('cyber'); // wraps
  });
  it('a swap is used for the day and the skipped skill comes next, locked', () => {
    const s0 = skillState([], kvs({ '2026-12-01': 'draw' }), '2026-12-01');
    expect(s0).toMatchObject({ expected: 'cyber', today: 'draw', swapped: true, locked: false });
    const s1 = skillState([log('2026-12-01')], kvs({ '2026-12-01': 'draw', '2026-12-02': 'photo' }), '2026-12-02');
    expect(s1).toMatchObject({ today: 'cyber', locked: true, lockReason: 'skipped' }); // the swap request is ignored
    const s2 = skillState([log('2026-12-01'), log('2026-12-02')], kvs({ '2026-12-01': 'draw' }), '2026-12-03');
    expect(s2).toMatchObject({ today: 'draw', locked: false });
  });
  it('a logged day is done and locked', () => {
    expect(skillState([log('2026-12-01')], [], '2026-12-01')).toMatchObject({ today: 'cyber', done: true, locked: true, lockReason: 'done' });
  });
});

describe('switch to the cycle', () => {
  const base: Habit[] = [{ id: 'cyber', name: 'Cybersecurity study (1h)', stat: 'skill', cadence: { type: 'daily' }, xp: 20 }];
  it('archives the daily cyber habit and adds the skill habit', () => {
    const out = planSkillCycle(base)!;
    expect(out.find((h) => h.id === 'cyber')?.archived).toBe(true);
    expect(out.find((h) => h.id === SKILL_HABIT)).toMatchObject({ cadence: { type: 'daily' }, stat: 'skill' });
  });
  it('does nothing once done', () => expect(planSkillCycle(planSkillCycle(base)!)).toBeNull());
});
