import type { ISODate, Stat } from '../types';
import type { DuelType } from './rules';

/* The shape of every shared couple item (couple_items.data). The id rules matter: items that both partners write about the same
   thing use one id per person (bets, reviews, checks, habitLogs, gratitude) so the two never overwrite each other.
   `user`, `from`, `to`, `for`, `by`, `addedBy`, `doneBy`, `claimedBy`, `createdBy` are account ids (useCouple().owner / status.partner_id). */

export interface RewardItem { title: string; /** streak points needed */ at: number; unlockedAt?: string; claimedAt?: string; claimedBy?: string }
export interface SharedTask { title: string; done: boolean; doneAt?: string; doneBy?: string; addedBy: string; date?: ISODate }
export interface SharedHabit { name: string; xp: number; stat: Stat; archived?: boolean }
/** id `${habitId}:${date}:${user}` */
export interface SharedHabitLog { habitId: string; date: ISODate; user: string }
export interface Cheer { from: string; to: string; text: string; at: string; seenAt?: string }
/** id `${date}:${from}`; shown to the partner from the next morning */
export interface GratitudeNote { from: string; to: string; date: ISODate; text: string }
export interface Challenge { title: string; days: number; start: ISODate; createdBy: string; archived?: boolean }
/** id `${challengeId}:${date}:${user}` */
export interface ChallengeCheck { challengeId: string; date: ISODate; user: string }
export interface DateIdea { text: string; addedBy: string; drawnAt?: string; doneAt?: string }
export interface Quest { title: string; /** who does it */ for: string; /** who set it */ by: string; done?: boolean; doneAt?: string }
/** id = the week's Monday */
export interface WeekPlan { duel: DuelType }
/** id `${week}:${user}`: what this person owes if they lose */
export interface Bet { week: ISODate; user: string; owes: string }
/** id `${week}:${user}` */
export interface Review { week: ISODate; user: string; win: string; fix: string }
/** id `${date}:${for}`: the partner carried this person's missed day (once a month per rescuer) */
export interface RescueItem { date: ISODate; for: string; by: string }

/** Personal XP for couple actions (each person writes their own; the refs make each award happen once). */
export const COUPLE_XP = { quest: 15, gratitude: 5, check: 5, sharedHabit: 0 } as const;
