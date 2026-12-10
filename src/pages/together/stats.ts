import type { ISODate } from '../../types';
import { addDays, weekStart } from '../../lib/dates';
import { dayResult, duelScore, type DuelType, type DuoStreak, type Person } from '../../couple/rules';
import type { Challenge, ChallengeCheck, Cheer, DateIdea, GratitudeNote, Quest, RescueItem, RewardItem } from '../../couple/items';

/* Pure numbers behind the Together page (badges, year in review, challenges, rescue, the date jar).
   Nothing here touches React or a store, so it is unit tested directly (tests/unit/couple/together-stats.test.ts). */

export interface Row<T> { id: string; data: T; updated_at?: string }

/** A reward's state on the ladder. */
export function rewardState(r: RewardItem, points: number): 'locked' | 'unlocked' | 'claimed' {
  if (r.claimedAt) return 'claimed';
  return r.unlockedAt || points >= r.at ? 'unlocked' : 'locked';
}

/** Monday-weeks from the week of `since` up to (and including) `lastWeek`: the duels that are over. */
export function completedWeeks(since: ISODate, today: ISODate): ISODate[] {
  const out: ISODate[] = [];
  const last = addDays(weekStart(today), -7);
  for (let w = weekStart(since); w <= last; w = addDays(w, 7)) out.push(w);
  return out;
}

/** Duels won by each person over completed weeks (optionally only weeks that start in `year`). */
export function duelsWon(me: Person, partner: Person, since: ISODate, today: ISODate, duo: DuoStreak, typeOf: (week: ISODate) => DuelType, year?: string) {
  let mine = 0, theirs = 0;
  for (const w of completedWeeks(since, today)) {
    if (year && !w.startsWith(year)) continue;
    const s = duelScore(typeOf(w), me, partner, w, addDays(w, 6), duo);
    if (s.leader === 'me') mine++; else if (s.leader === 'partner') theirs++;
  }
  return { me: mine, partner: theirs };
}

export interface ChallengeProgress { end: ISODate; dayIndex: number; mine: number; theirs: number; finished: boolean; checkedToday: { me: boolean; partner: boolean } }
/** Progress of one challenge: check-ins per person, and finished once its last day has passed or both checked in every day. */
export function challengeProgress(c: Challenge, id: string, checks: ChallengeCheck[], meId: string, partnerId: string, today: ISODate): ChallengeProgress {
  const end = addDays(c.start, c.days - 1);
  const mineSet = new Set<string>(), theirSet = new Set<string>();
  for (const k of checks) {
    if (k.challengeId !== id || k.date < c.start || k.date > end) continue;
    if (k.user === meId) mineSet.add(k.date); else if (k.user === partnerId) theirSet.add(k.date);
  }
  let dayIndex = 0;
  for (let d = c.start; d <= today && d <= end; d = addDays(d, 1)) dayIndex++;
  const finished = today > end || (mineSet.size >= c.days && theirSet.size >= c.days);
  return { end, dayIndex, mine: mineSet.size, theirs: theirSet.size, finished, checkedToday: { me: mineSet.has(today), partner: theirSet.has(today) } };
}

/** Can I carry my partner's yesterday? Only when they missed it, it is inside the couple's history, it is not carried yet,
    and I have not rescued anyone this calendar month. */
export function rescueState(partner: Person, meId: string, since: ISODate, today: ISODate, rescues: Row<RescueItem>[]): { show: boolean; done: boolean; usedThisMonth: boolean; date: ISODate } {
  const y = addDays(today, -1);
  const month = today.slice(0, 7);
  const done = rescues.some((r) => r.data.date === y && r.data.for === partner.id);
  const usedThisMonth = rescues.some((r) => r.data.by === meId && (r.updated_at ? toLocalMonth(r.updated_at) : r.data.date.slice(0, 7)) === month);
  const missed = y >= since && dayResult(partner.habits, partner.habitLogs, y).kind === 'none';
  return { show: missed && !done && !usedThisMonth, done, usedThisMonth, date: y };
}
const toLocalMonth = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso.slice(0, 7) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

/** Pick a random idea that has not been drawn yet. `rand` is injectable for tests. */
export function drawIdea<T extends Row<DateIdea>>(ideas: T[], rand: () => number = Math.random): T | null {
  const pool = ideas.filter((i) => !i.data.drawnAt);
  if (!pool.length) return null;
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}

export interface CoupleData {
  rewards: Row<RewardItem>[]; cheers: Row<Cheer>[]; gratitude: Row<GratitudeNote>[]; challenges: Row<Challenge>[]; checks: Row<ChallengeCheck>[]; quests: Row<Quest>[];
}

/** The counts that rules.badges() needs, computed from the data. */
export function badgeCounts(d: CoupleData, duo: DuoStreak, me: Person, partner: Person, since: ISODate, today: ISODate, typeOf: (w: ISODate) => DuelType) {
  return {
    best: duo.best,
    amazingTogether: duo.days.filter((x) => x.me === 'amazing' && x.partner === 'amazing').length,
    cheersSent: d.cheers.filter((c) => c.data.from === me.id).length,
    duelsWon: duelsWon(me, partner, since, today, duo, typeOf).me,
    rewardsClaimed: d.rewards.filter((r) => r.data.claimedAt).length,
    notes: d.gratitude.filter((g) => g.data.from === me.id).length,
    challengesDone: d.challenges.filter((c) => challengeProgress(c.data, c.id, d.checks.map((k) => k.data), me.id, partner.id, today).finished).length,
    questsDone: d.quests.filter((q) => q.data.for === me.id && q.data.done).length,
    days: duo.days.length,
  };
}

/** A compact look back over the current calendar year (days before linking do not count). */
export function yearInReview(d: CoupleData, duo: DuoStreak, me: Person, partner: Person, since: ISODate, today: ISODate, typeOf: (w: ISODate) => DuelType) {
  const year = today.slice(0, 4);
  const inYear = (s?: string) => !!s && s.slice(0, 4) === year;
  const days = duo.days.filter((x) => inYear(x.date));
  // best run inside this year: count consecutive days both were good (saved days keep it alive, a broken day resets it)
  let run = 0, best = 0;
  for (const x of days) { if (x.state === 'both') run++; else if (x.state === 'broken') run = 0; best = Math.max(best, run); }
  return {
    year,
    daysLinked: days.length,
    best,
    goodTogether: days.filter((x) => x.state === 'both').length,
    amazingTogether: days.filter((x) => x.me === 'amazing' && x.partner === 'amazing').length,
    rewardsClaimed: d.rewards.filter((r) => inYear(r.data.claimedAt)).length,
    challengesDone: d.challenges.filter((c) => inYear(c.data.start) && challengeProgress(c.data, c.id, d.checks.map((k) => k.data), me.id, partner.id, today).finished).length,
    cheers: d.cheers.filter((c) => inYear(c.data.at)).length,
    notes: d.gratitude.filter((g) => inYear(g.data.date)).length,
    duels: duelsWon(me, partner, since, today, duo, typeOf, year),
  };
}
