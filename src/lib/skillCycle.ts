import { useStore } from '../store';
import type { Habit, HabitLog, ISODate } from '../types';

/** Skill of the day: a repeating cycle, advanced by what was actually done (not by weekday).
    The owner's order: cyber, draw, cyber, photo. A different skill can be picked for a day ("swap"),
    but the skill that was swapped away is locked in for the next session, so nothing is skipped twice in a row. */
export type SkillId = 'cyber' | 'draw' | 'photo';
export const SKILLS: Record<SkillId, { title: string; line: string }> = {
  cyber: { title: 'Cybersecurity', line: 'Cybersecurity. One concept, understood properly, hands on the keyboard.' },
  draw: { title: 'Drawing', line: 'Drawing. Portraits, hand and eye, slowly.' },
  photo: { title: 'Photography', line: 'Photography. One theme, a few good shots, keep the best.' },
};
export const SKILL_CYCLE: SkillId[] = ['cyber', 'draw', 'cyber', 'photo'];
export const SKILL_HABIT = 'skill';
/** kv row per day: which skill that day is for ('skill:2026-12-01' = 'draw'). Written on a swap and when the day is logged. */
export const skillKey = (date: ISODate) => `skill:${date}`;
const isSkill = (v: string | undefined): v is SkillId => v === 'cyber' || v === 'draw' || v === 'photo';

export interface SkillState {
  /** the skill the cycle says is next */
  expected: SkillId;
  /** the skill for today (expected, or the swap) */
  today: SkillId;
  /** true when today's skill was swapped away from the expected one */
  swapped: boolean;
  /** true when swapping is not allowed today (the previous session was a swap, or today is already logged) */
  locked: boolean;
  /** why it is locked, when it is */
  lockReason?: 'skipped' | 'done';
  done: boolean;
}

/** Pure: walk the logged skill days in date order and work out where the cycle is. */
export function skillState(logs: HabitLog[], kv: { id: string; value: string }[], date: ISODate): SkillState {
  const kvv = new Map(kv.map((k) => [k.id, k.value]));
  const days = logs.filter((l) => l.habitId === SKILL_HABIT && l.date < date).map((l) => l.date).sort();
  let pos = 0; let lastWasSwap = false;
  for (const d of [...new Set(days)]) {
    const want = SKILL_CYCLE[pos % SKILL_CYCLE.length];
    const v = kvv.get(skillKey(d)); const did = isSkill(v) ? v : want;
    if (did === want) { pos++; lastWasSwap = false; } else lastWasSwap = true;
  }
  const expected = SKILL_CYCLE[pos % SKILL_CYCLE.length];
  const done = logs.some((l) => l.habitId === SKILL_HABIT && l.date === date);
  const v = kvv.get(skillKey(date));
  const today = lastWasSwap ? expected : isSkill(v) ? v : expected;
  return { expected, today, swapped: today !== expected, done, locked: done || lastWasSwap, lockReason: done ? 'done' : lastWasSwap ? 'skipped' : undefined };
}

export const SKILL_HABIT_DEF: Habit = { id: SKILL_HABIT, name: 'Skill of the day (1h)', stat: 'skill', cadence: { type: 'daily' }, xp: 20, minimum: '20 minutes' };
export const SKILL_FLAG = 'skill-cycle-v1';

/** Pure: the habit changes for the switch to the cycle. The old daily "Cybersecurity study" habit is archived
    (its history stays), and the "Skill of the day" habit is added. Null when there is nothing to change. */
export function planSkillCycle(habits: Habit[]): Habit[] | null {
  const hasSkill = habits.some((h) => h.id === SKILL_HABIT);
  const cyber = habits.find((h) => h.id === 'cyber' && !h.archived);
  if (hasSkill && !cyber) return null;
  const out = habits.map((h) => (h.id === 'cyber' ? { ...h, archived: true } : h));
  return hasSkill ? out : [...out, SKILL_HABIT_DEF];
}

/** Run once, after the first cloud sync when signed in (so a fresh device edits the server's habits, not seed copies). */
export function scheduleSkillCycle(cloud: boolean): void {
  const ready = () => !cloud || !!useStore.getState().syncCache?.ready;
  const attempt = (): boolean => {
    const s = useStore.getState();
    if (s.kv.some((k) => k.id === SKILL_FLAG)) return true;
    if (!ready()) return false;
    const habits = planSkillCycle(s.habits);
    useStore.setState({ ...(habits ? { habits } : {}), kv: [...s.kv, { id: SKILL_FLAG, value: '1' }] });
    return true;
  };
  try {
    if (attempt()) return;
    const off = useStore.subscribe(() => { if (attempt()) off(); });
  } catch { /* storage unavailable */ }
}
