import type { Stat, XPEvent } from '../types';

export const STATS: Stat[] = ['body', 'mind', 'skill', 'discipline'];
export const STAT_LABEL: Record<Stat, string> = { body: 'Body', mind: 'Mind', skill: 'Skill', discipline: 'Discipline' };

/** XP needed to go from level L to L+1. Gentle curve. */
export const xpForLevel = (level: number) => Math.round(100 + (level - 1) * 60 + Math.pow(level - 1, 1.6) * 8);

export interface LevelInfo { level: number; into: number; need: number; pct: number; total: number }

/** Total XP (never negative) -> level info. Level never drops below what's earned; floor at 0 total. */
export function levelFromXP(totalRaw: number): LevelInfo {
  const total = Math.max(0, totalRaw);
  let level = 1, rest = total;
  while (rest >= xpForLevel(level)) { rest -= xpForLevel(level); level++; }
  const need = xpForLevel(level);
  return { level, into: rest, need, pct: rest / need, total };
}

/** XP per stat, floored at 0 at every step (in date order, a day's gains before its penalties): penalties can take a
    stat down to 0 but never into debt, so XP earned after a bad stretch always counts. */
export function sumByStat(events: XPEvent[]): Record<Stat, number> {
  const out: Record<Stat, number> = { body: 0, mind: 0, skill: 0, discipline: 0 };
  const sorted = [...events].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount));
  for (const e of sorted) if (out[e.stat] !== undefined) out[e.stat] = Math.max(0, out[e.stat] + e.amount);
  return out;
}

/** Overall level is derived from the combined XP of all four stats. */
export const overallXP = (events: XPEvent[]) => Object.values(sumByStat(events)).reduce((a, b) => a + b, 0);

export const TASK_XP = { 1: 10, 2: 20, 3: 40 } as const;
export const MISSED_PENALTY = 8; // per missed scheduled habit-day, applied by store.settleDay
