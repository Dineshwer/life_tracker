import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useStore } from '../../src/store';
import { seed } from '../../src/seed';
import { applyPack, listPacks, REHAB_HABITS } from '../../src/lib/starterPack';
import { hiddenTabs } from '../../src/lib/tabs';
import { isRehabPlan, loadPlan, programPlanRehab, type Plan } from '../../src/pages/gym/lib';
import { MOBILITY, SKILLS } from '../../src/pages/gym/program';
import type { Channel, Course, XPEvent } from '../../src/types';

const NOW = new Date(2026, 11, 10, 9, 0);
const kv = (id: string) => useStore.getState().kv.find((k) => k.id === id)?.value;
const XP: XPEvent[] = [
  { id: 'x1', date: '2026-12-01', stat: 'body', amount: 30, reason: 'Gym', ref: 'habit:gym:2026-12-01' },
  { id: 'x2', date: '2026-12-02', stat: 'mind', amount: -10, reason: 'Missed: Meditate', ref: 'miss:meditate:2026-12-02' },
];
const CH: Channel[] = [
  { id: 'a', handle: '@a', topic: 'sec' },
  { id: 'b', handle: '@b', topic: 'sec', list: 'mine' },
  { id: 'c', handle: '@c', topic: 'sec', list: 'hidden' },
  { id: 'd', handle: '@d', topic: 'sec', list: 'suggested' },
];
const CO = [
  { id: 'pl1', kind: 'playlist', title: 'One', topic: 'sec', list: 'mine', origin: 'pick' },
  { id: 'pl2', kind: 'playlist', title: 'Two', topic: 'sec', list: 'hidden', origin: 'pick' },
] as unknown as Course[];

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(NOW);
  useStore.setState({ ...seed(), xp: XP.map((e) => ({ ...e })), habitLogs: [], kv: [], channels: CH.map((c) => ({ ...c })), courses: CO.map((c) => ({ ...c })), settledThrough: '2026-12-09', holdSettle: false } as never);
});
afterEach(() => { vi.useRealTimers(); });

describe('starter pack: rehab', () => {
  it('is listed as a draft', () => {
    expect(listPacks()).toEqual([expect.objectContaining({ id: 'rehab', name: 'Rehab and routine (her setup)', draft: true })]);
  });

  it('sets up habits, wake time, gym plan, hidden tabs and an empty Entertainment', () => {
    const before = useStore.getState().habits.filter((h) => !h.archived).map((h) => h.id);
    const msg = applyPack('rehab');
    expect(msg).toMatch(/^Set up: 10 habits/);
    const s = useStore.getState();
    const active = s.habits.filter((h) => !h.archived);
    expect(active.map((h) => h.id).sort()).toEqual(REHAB_HABITS.map((h) => h.id).sort());
    // everything else that was active is archived, not deleted
    for (const id of before.filter((x) => !REHAB_HABITS.some((h) => h.id === x))) expect(s.habits.find((h) => h.id === id)?.archived).toBe(true);
    const gym = s.habits.find((h) => h.id === 'gym')!;
    expect(gym).toMatchObject({ name: 'Gym (full session)', stat: 'body', xp: 30, mustDo: true, cadence: { type: 'weekly', perWeek: 3 }, minimum: '15 min of rehab at home' });
    expect(s.habits.find((h) => h.id === 'rehab')).toMatchObject({ mustDo: true, xp: 20, cadence: { type: 'daily' } });
    expect(s.habits.find((h) => h.id === 'vit-d3')?.cadence).toEqual({ type: 'days', days: [2] });
    expect(s.habits.find((h) => h.id === 'read')).toMatchObject({ stat: 'mind', xp: 15, minimum: '5 pages' });
    expect(active.filter((h) => h.mustDo).map((h) => h.id).sort()).toEqual(['gym', 'rehab']);

    expect(s.settings.wakeTime).toBe('06:50');
    expect(hiddenTabs()).toEqual(['/one']);

    const plan = JSON.parse(kv('ledger-gym-plan')!) as Plan;
    expect(isRehabPlan(plan)).toBe(true);
    expect(plan.sessions.map((x) => x.id)).toEqual(['r1', 'r2', 'r3', 'r4']);
    expect(plan.sessions[3]).toMatchObject({ kind: 'mobility', routine: 'neck' });
    expect(kv('ledger-gym-mode')).toBe('A');
    expect(kv('ledger-gym-start')).toBe('2026-12-10');

    expect(s.channels.map((c) => [c.id, c.list])).toEqual([['a', 'suggested'], ['b', 'suggested'], ['c', 'hidden'], ['d', 'suggested']]);
    expect(s.courses.map((c) => [c.id, c.list])).toEqual([['pl1', 'suggested'], ['pl2', 'hidden']]);
  });

  it('never touches XP history', () => {
    applyPack('rehab');
    expect(useStore.getState().xp).toEqual(XP);
    applyPack('rehab');
    expect(useStore.getState().xp).toEqual(XP);
  });

  it('is safe to run twice (same result, edits to the rehab plan kept)', () => {
    applyPack('rehab');
    const s1 = useStore.getState();
    const snap = { habits: JSON.stringify(s1.habits), channels: JSON.stringify(s1.channels), courses: JSON.stringify(s1.courses), settings: JSON.stringify(s1.settings) };
    // she edits her plan and a day passes: running the pack again keeps both
    const edited = loadPlan('A'); edited.sessions[0].name = 'Legs (edited)';
    useStore.getState().setKV('ledger-gym-plan', JSON.stringify(edited));
    vi.setSystemTime(new Date(2026, 11, 11, 9, 0));
    const msg = applyPack('rehab');
    expect(msg).toMatch(/gym plan kept/);
    expect(msg).not.toMatch(/archived/);
    const s2 = useStore.getState();
    expect(JSON.stringify(s2.habits)).toBe(snap.habits);
    expect(JSON.stringify(s2.channels)).toBe(snap.channels);
    expect(JSON.stringify(s2.courses)).toBe(snap.courses);
    expect(JSON.stringify(s2.settings)).toBe(snap.settings);
    expect(s2.habits.filter((h) => h.id === 'gym')).toHaveLength(1);
    expect(loadPlan('A').sessions[0].name).toBe('Legs (edited)');
    expect(kv('ledger-gym-start')).toBe('2026-12-10');
    expect(hiddenTabs()).toEqual(['/one']);
  });

  it('restores a pack habit that was archived', () => {
    useStore.getState().upsert('habits', { id: 'read', name: 'Read', stat: 'mind', cadence: { type: 'daily' }, xp: 10, archived: true });
    applyPack('rehab');
    expect(useStore.getState().habits.find((h) => h.id === 'read')).toMatchObject({ archived: false, name: 'Read instead of Instagram' });
  });

  it('an unknown pack does nothing', () => {
    const before = JSON.stringify(useStore.getState().habits);
    expect(applyPack('nope')).toBe('Nothing to apply.');
    expect(JSON.stringify(useStore.getState().habits)).toBe(before);
  });
});

describe('rehab content', () => {
  it('the neck routine comes first and the beginner ladders lead the skills', () => {
    expect(MOBILITY[0]).toMatchObject({ id: 'neck', minutes: 12 });
    expect(MOBILITY[0].blurb).toMatch(/tingling worse or spread/);
    expect(SKILLS.slice(0, 2).map((s) => s.id)).toEqual(['first-pushup', 'first-pullup']);
  });
  it('every rehab workout starts with two rehab drills and carries the stop rule', () => {
    for (const s of programPlanRehab().sessions) {
      expect(s.blurb).toContain('Stop if the tingling gets worse or spreads; go back one step.');
      if (s.kind === 'workout') expect(s.exercises[0].name).toBe('Chin tucks');
    }
  });
});
