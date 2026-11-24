import { describe, it, expect } from 'vitest';
import { planHabitFull, FULL_NAMES } from '../../../src/lib/habitFull';

describe('habit full amounts in names', () => {
  it('renames starter habits that still have the default name', () => {
    expect(planHabitFull([{ id: 'meditate', name: 'Meditation' }])).toEqual([{ id: 'meditate', name: 'Meditation (10 min)' }]);
  });
  it('leaves renamed, custom and already-updated habits alone', () => {
    expect(planHabitFull([{ id: 'meditate', name: 'Morning sit' }, { id: 'x', name: 'Meditation' }, { id: 'read', name: 'Reading (20 pages)' }])).toEqual([]);
  });
  it('every new name keeps the old name as a prefix', () => {
    for (const [, [o, n]] of Object.entries(FULL_NAMES)) expect(n.startsWith(o + ' (')).toBe(true);
  });
});
