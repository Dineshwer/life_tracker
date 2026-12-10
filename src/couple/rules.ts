import type { Habit, HabitLog, ISODate, XPEvent } from '../types';
import { addDays, fromISO, weekDays, weekStart } from '../lib/dates';
import { xpForLevel } from '../lib/xp';

/* Couple-mode rules. Pure functions over two people's data, so both phones compute the same thing from the same data.

   A person's day:
     due      = active habits scheduled that day (daily, fixed weekdays) + weekly habits that were logged that day or are still needed this week
     pct      = logged (minimum or full) / due
     good     = every must-do is satisfied. A daily / weekday must-do must be logged that day. A weekly must-do is satisfied when it was
                logged that day, or when the week can still reach its target (so rest days do not break a good day).
                A person with no must-dos needs pct >= 50% for a good day.
     amazing  = good and pct >= 80%. Counts 1.5x toward rewards.
   Duo streak: grows each day BOTH have a good (or amazing) day. A day one of you misses is saved by that person's weekly freeze
     (one per person per Monday-week), or by a rescue the partner made for it. Otherwise the streak restarts. Today never breaks it.
   Points (rewards ladder): within the current streak, a day both amazing = 1.5, a day both at least good = 1, a frozen day = 0. */

export type DayKind = 'none' | 'good' | 'amazing';
export interface Person { id: string; name: string; habits: Habit[]; habitLogs: HabitLog[]; xp: XPEvent[] }
export interface DayResult { date: ISODate; kind: DayKind; pct: number; due: number; done: number; mustTotal: number; mustDone: number; logged: number }

const isWeekly = (h: Habit) => h.cadence.type === 'weekly';
const scheduled = (h: Habit, d: ISODate) => h.cadence.type === 'daily' || (h.cadence.type === 'days' && h.cadence.days.includes(fromISO(d).getDay()));

function logIndex(logs: HabitLog[]): Map<string, HabitLog> {
  const m = new Map<string, HabitLog>();
  for (const l of logs) m.set(`${l.habitId}|${l.date}`, l);
  return m;
}

/** One person's day. `logs` may be the whole log list (indexed internally). */
export function dayResult(habits: Habit[], logs: HabitLog[] | Map<string, HabitLog>, date: ISODate): DayResult {
  const idx = logs instanceof Map ? logs : logIndex(logs);
  const active = habits.filter((h) => !h.archived);
  const week = weekDays(date);
  const after = week.filter((x) => x > date).length;
  let due = 0, done = 0, mustTotal = 0, mustDone = 0, logged = 0;
  for (const h of active) {
    const today = idx.get(`${h.id}|${date}`);
    if (today) logged++;
    if (isWeekly(h)) {
      const per = (h.cadence as { perWeek: number }).perWeek;
      const before = week.filter((x) => x < date && idx.has(`${h.id}|${x}`)).length;
      const stillNeeded = before < per;
      if (today || stillNeeded) { due++; if (today) done++; }
      if (h.mustDo) {
        mustTotal++;
        const reachable = per - before - (today ? 1 : 0) <= after; // the target can still be met in the days left
        if (today || !stillNeeded || reachable) mustDone++;
      }
    } else if (scheduled(h, date)) {
      due++; if (today) done++;
      if (h.mustDo) { mustTotal++; if (today) mustDone++; }
    }
  }
  const pct = due ? done / due : 0;
  const good = due > 0 && (mustTotal > 0 ? mustDone === mustTotal : pct >= 0.5);
  return { date, kind: good ? (pct >= 0.8 ? 'amazing' : 'good') : 'none', pct, due, done, mustTotal, mustDone, logged };
}

export interface Rescue { date: ISODate; for: string; by: string }
export interface DuoDay { date: ISODate; me: DayKind; partner: DayKind; meSaved?: 'freeze' | 'rescue'; partnerSaved?: 'freeze' | 'rescue'; state: 'both' | 'saved' | 'broken' | 'pending'; points: number }
export interface DuoStreak { days: DuoDay[]; streak: number; points: number; best: number; freezesLeft: { me: number; partner: number }; today: DuoDay | undefined }

/** Walk every day from `since` to `today` (inclusive) and compute the duo streak. */
export function duoStreak(me: Person, partner: Person, since: ISODate, today: ISODate, rescues: Rescue[] = []): DuoStreak {
  const mi = logIndex(me.habitLogs), pi = logIndex(partner.habitLogs);
  const rescued = (who: string, d: ISODate) => rescues.some((r) => r.for === who && r.date === d);
  const days: DuoDay[] = [];
  let streak = 0, points = 0, best = 0;
  const used = new Map<string, Set<string>>(); // week -> who used a freeze
  const freezeLeft = (who: string, d: ISODate) => !(used.get(weekStart(d))?.has(who));
  const spendFreeze = (who: string, d: ISODate) => { const w = weekStart(d); used.set(w, new Set([...(used.get(w) ?? []), who])); };
  for (let d = since; d <= today; d = addDays(d, 1)) {
    const a = dayResult(me.habits, mi, d).kind, b = dayResult(partner.habits, pi, d).kind;
    const day: DuoDay = { date: d, me: a, partner: b, state: 'both', points: 0 };
    if (a !== 'none' && b !== 'none') {
      day.points = a === 'amazing' && b === 'amazing' ? 1.5 : 1; streak++; points += day.points;
    } else if (d === today) {
      day.state = 'pending';
    } else {
      const save = (who: string, kind: DayKind): 'freeze' | 'rescue' | null | undefined => {
        if (kind !== 'none') return undefined;
        if (rescued(who, d)) return 'rescue';
        if (freezeLeft(who, d)) return 'freeze';
        return null;
      };
      const sa = save(me.id, a), sb = save(partner.id, b);
      if (sa === null || sb === null) { day.state = 'broken'; streak = 0; points = 0; }
      else {
        if (sa === 'freeze') spendFreeze(me.id, d);
        if (sb === 'freeze') spendFreeze(partner.id, d);
        day.meSaved = sa ?? undefined; day.partnerSaved = sb ?? undefined; day.state = 'saved';
      }
    }
    best = Math.max(best, streak);
    days.push(day);
  }
  return { days, streak, points, best, freezesLeft: { me: freezeLeft(me.id, today) ? 1 : 0, partner: freezeLeft(partner.id, today) ? 1 : 0 }, today: days[days.length - 1] };
}

/* ---------------- weekly duel ---------------- */
export type DuelType = 'points' | 'best7' | 'goodDays' | 'amazingDays' | 'fullPct';
export const DUELS: { id: DuelType; name: string; line: string }[] = [
  { id: 'points', name: 'Points race', line: 'Good day 1 point, amazing day 2, a freeze used −1. Most points wins.' },
  { id: 'best7', name: 'Best of 7', line: 'Each day, the higher % of your own habits wins the day. Most days won wins.' },
  { id: 'goodDays', name: 'Most good days', line: 'Most days with every must-do done.' },
  { id: 'amazingDays', name: 'Amazing days only', line: 'Most amazing days (must-dos plus 80%).' },
  { id: 'fullPct', name: 'Full, not minimum', line: 'Highest share of habits done in full. Minimums do not count.' },
];
export const BET_OPTIONS = [
  'Cooks dinner, or a breakfast in bed', 'A 15-minute massage', 'Pays for the next coffee or dessert', 'Plans the next date fully, winner just shows up',
  'Winner picks the movie or show for the week', 'Does a chore the winner hates (dishes, laundry)', 'Writes a handwritten letter or note',
  'A dare chosen by the winner (silly, never mean)', 'A small gift under a set budget', 'Winner controls the music on the next drive or outing',
];

export interface DuelScore { me: number; partner: number; leader: 'me' | 'partner' | 'tie'; unit: string }
/** Score one Monday-week (days up to `today` only). `duo` supplies the freezes used. */
export function duelScore(type: DuelType, me: Person, partner: Person, week: ISODate, today: ISODate, duo?: DuoStreak): DuelScore {
  const days = weekDays(week).filter((d) => d <= today);
  const mi = logIndex(me.habitLogs), pi = logIndex(partner.habitLogs);
  let a = 0, b = 0; let unit = 'points';
  for (const d of days) {
    const ra = dayResult(me.habits, mi, d), rb = dayResult(partner.habits, pi, d);
    if (type === 'points') {
      a += ra.kind === 'amazing' ? 2 : ra.kind === 'good' ? 1 : 0; b += rb.kind === 'amazing' ? 2 : rb.kind === 'good' ? 1 : 0;
      const dd = duo?.days.find((x) => x.date === d);
      if (dd?.meSaved === 'freeze') a -= 1; if (dd?.partnerSaved === 'freeze') b -= 1;
    } else if (type === 'best7') { unit = 'days won'; if (d < today || (ra.done + rb.done > 0)) { if (ra.pct > rb.pct) a++; else if (rb.pct > ra.pct) b++; } }
    else if (type === 'goodDays') { unit = 'good days'; if (ra.kind !== 'none') a++; if (rb.kind !== 'none') b++; }
    else if (type === 'amazingDays') { unit = 'amazing days'; if (ra.kind === 'amazing') a++; if (rb.kind === 'amazing') b++; }
  }
  if (type === 'fullPct') {
    unit = '% in full';
    const share = (p: Person, idx: Map<string, HabitLog>) => {
      let due = 0, full = 0;
      for (const d of days) { const r = dayResult(p.habits, idx, d); due += r.due; for (const h of p.habits) if (idx.get(`${h.id}|${d}`)?.level === 'full') full++; }
      return due ? Math.round((full / due) * 100) : 0;
    };
    a = share(me, mi); b = share(partner, pi);
  }
  return { me: a, partner: b, leader: a > b ? 'me' : b > a ? 'partner' : 'tie', unit };
}

/* ---------------- couple level ---------------- */
export const TOGETHER_BONUS = 20;
/** Couple XP: both people's net XP per day (never below 0 for a day) since linking, plus a bonus for every day you were both good. */
export function coupleXP(me: Person, partner: Person, duo: DuoStreak, since: ISODate): number {
  const byDay = new Map<string, number>();
  for (const e of [...me.xp, ...partner.xp]) if (e.date >= since) byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.amount);
  let total = 0;
  for (const v of byDay.values()) total += Math.max(0, v);
  total += duo.days.filter((d) => d.state === 'both').length * TOGETHER_BONUS;
  return Math.round(total);
}
export function coupleLevel(xp: number): { level: number; into: number; need: number; pct: number } {
  let level = 1, rest = Math.max(0, xp);
  const cost = (l: number) => xpForLevel(l) * 2;
  while (rest >= cost(level)) { rest -= cost(level); level++; }
  return { level, into: rest, need: cost(level), pct: rest / cost(level) };
}

/* ---------------- combo bonus ---------------- */
export const COMBO_XP = 5;
/** The same habit (same id, or the same name without the bracketed amount) done by both on the same day. */
export const habitKey = (h: Habit) => h.name.replace(/\(.*?\)/g, '').trim().toLowerCase();
export function combos(me: Person, partner: Person, dates: ISODate[]): { key: string; date: ISODate; habit: Habit }[] {
  const out: { key: string; date: ISODate; habit: Habit }[] = [];
  const pKeys = new Map<string, Habit>(); for (const h of partner.habits) { pKeys.set(h.id, h); pKeys.set(habitKey(h), h); }
  const mi = logIndex(me.habitLogs), pi = logIndex(partner.habitLogs);
  for (const d of dates) for (const h of me.habits) {
    if (h.archived || !mi.has(`${h.id}|${d}`)) continue;
    const ph = pKeys.get(h.id) ?? pKeys.get(habitKey(h));
    if (ph && pi.has(`${ph.id}|${d}`)) out.push({ key: habitKey(h), date: d, habit: h });
  }
  return out;
}

/* ---------------- badges ---------------- */
export interface Badge { id: string; name: string; line: string; earned: boolean }
export function badges(s: { best: number; amazingTogether: number; cheersSent: number; duelsWon: number; rewardsClaimed: number; notes: number; challengesDone: number; questsDone: number; days: number }): Badge[] {
  const b = (id: string, name: string, line: string, earned: boolean): Badge => ({ id, name, line, earned });
  return [
    b('linked', 'Linked up', 'You joined as a couple.', true),
    b('streak7', 'One week strong', 'A 7-day duo streak.', s.best >= 7),
    b('streak30', 'A month together', 'A 30-day duo streak.', s.best >= 30),
    b('streak100', 'Hundred club', 'A 100-day duo streak.', s.best >= 100),
    b('amazing1', 'Amazing together', 'A day you were both amazing.', s.amazingTogether >= 1),
    b('amazing10', 'Dream team', '10 days you were both amazing.', s.amazingTogether >= 10),
    b('cheers10', 'Cheerleader', '10 cheers sent.', s.cheersSent >= 10),
    b('duel3', 'Champion', '3 weekly duels won.', s.duelsWon >= 3),
    b('reward1', 'First reward', 'Claimed your first reward.', s.rewardsClaimed >= 1),
    b('notes5', 'Grateful', '5 gratitude notes written.', s.notes >= 5),
    b('challenge1', 'Challenge done', 'Finished a couple challenge.', s.challengesDone >= 1),
    b('quests10', 'Love in action', '10 love-language quests done.', s.questsDone >= 10),
  ];
}

/* ---------------- defaults ---------------- */
export const DEFAULT_LADDER: { at: number; title: string }[] = [
  { at: 3, title: 'A dessert, her pick' }, { at: 7, title: 'Movie night' }, { at: 14, title: 'Café date' }, { at: 21, title: 'Small gifts for each other' },
  { at: 30, title: 'Dinner out' }, { at: 45, title: 'A new experience together' }, { at: 60, title: 'Day trip' }, { at: 100, title: 'Weekend away' },
];
export const QUEST_IDEAS = ['Cook a meal for them', 'Write a handwritten note', 'Plan a small surprise', 'Give a 10-minute massage', 'Take a walk together, phones away',
  'Make them a playlist', 'Do one of their chores', 'Tell them 3 things you love about them', 'Bring their favourite snack', 'Plan the next date'];
export const CHALLENGE_IDEAS = [{ title: 'No junk food', days: 7 }, { title: '10k steps a day', days: 7 }, { title: 'Read 20 minutes a day', days: 30 }, { title: 'Screens off by 11 pm', days: 7 }, { title: 'Drink 2 litres of water', days: 30 }];
export const MOOD_WORDS: Record<number, string> = { 1: 'Low', 2: 'Meh', 3: 'Okay', 4: 'Good', 5: 'Great' };
export const SLOTS = ['morning', 'afternoon', 'evening', 'night'] as const;
export const slotFor = (hour: number) => (hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 21 ? 'evening' : 'night');
