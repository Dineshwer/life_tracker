import type { TopicId, FinSub } from './entertainment/contract';
export type Stat = 'body' | 'mind' | 'skill' | 'discipline';
export type ISODate = string; // YYYY-MM-DD, local time

export interface Habit {
  id: string;
  name: string;
  stat: Stat;
  /** daily, or N times per week, or fixed weekdays (0=Sun) */
  cadence: { type: 'daily' } | { type: 'weekly'; perWeek: number } | { type: 'days'; days: number[] };
  /** description of the minimum version that still counts */
  minimum?: string;
  xp: number; // XP for a full completion; minimum gives 50%
  archived?: boolean;
  /** optional numeric target, e.g. 20 minutes */
  unit?: { label: string; target: number };
  /** must-do: needed for a good day (couple mode) */
  mustDo?: boolean;
}

export interface HabitLog {
  id: string;
  habitId: string;
  date: ISODate;
  level: 'full' | 'min';
  amount?: number;
  note?: string;
}

export type TaskContext = 'job' | 'agency' | 'personal' | 'learning';

export interface Task {
  id: string;
  title: string;
  done: boolean;
  doneAt?: string;
  date?: ISODate;
  context: TaskContext;
  tags: string[];
  parentId?: string; // subtask
  recurrence?: { every: 'day' | 'week' | 'month'; interval: number };
  horizon?: 'today' | 'short' | 'long'; // short-term / long-term goal
  effort: 1 | 2 | 3; // drives XP: 10 / 20 / 40
  stat: Stat;
}

export interface TimeBlock {
  id: string;
  title: string;
  start: string; // HH:MM
  end: string;
  day: 'weekday' | 'weekend' | 'all';
  fixed?: boolean; // job, agency minimum
  kind: 'fixed' | 'agency' | 'habit' | 'focus' | 'free';
  habitId?: string;
}

export interface WorkoutSet { id: string; exercise: string; reps: number; weight: number; unit: 'kg' | 'bw' | 'sec'; note?: string }
/** One planned exercise inside today's session. Edits here apply to today only unless saved back to the plan. */
export interface QueueItem { id: string; name: string; sets: number; reps: number; unit: 'kg' | 'bw' | 'sec'; demo?: string; text?: string; note?: string; skipped?: boolean; /** rep-total mode (Plan B): reps to reach in any number of sets */ total?: number; /** time cap in minutes for the total */ minutes?: number }
export interface Workout { id: string; date: ISODate; name: string; sets: WorkoutSet[]; notes?: string; /** today's ordered exercise list */ queue?: QueueItem[]; /** the plan session it came from */ planId?: string }
export interface BodyEntry { id: string; date: ISODate; weightKg?: number; measurements?: Record<string, number>; /** legacy: progress photos were removed (2026-12); old entries may still carry one */ photo?: string }

export interface JournalEntry { id: string; date: ISODate; body: string; mood?: 1 | 2 | 3 | 4 | 5; energy?: 1 | 2 | 3 | 4 | 5; kind: 'daily' | 'weekly' }

export interface Reward { id: string; title: string; cost: number; /** total XP needed */ claimedAt?: string }

export interface XPEvent { id: string; date: ISODate; stat: Stat; amount: number; reason: string; ref?: string }

export interface Settings {
  theme: 'dark' | 'light';
  /** visual skin id, see src/themes.ts (undefined = canopy) */
  skin?: string;
  wakeTime: string; // HH:MM target
  weekendWake?: string;
  name: string;
}

export interface WakeLog { date: ISODate; time: string }

export interface Book {
  id: string; title: string; author?: string; status: 'reading' | 'done' | 'queued';
  /** which shelf: self-growth books or stories (undefined = self-growth) */
  kind?: 'self' | 'story';
  pages?: number; page?: number; startedAt?: string; finishedAt?: string; /** 1-5 */ rating?: number;
}
export interface Conversation { id: string; date: ISODate; who: string; note?: string }

/** One logged rejection in the 1,000-rejections challenge. */
export interface Rejection { id: string; date: ISODate; createdAt: string; /** what I did to get it */ what: string; /** who / where (optional) */ who?: string; /** what I learned (optional) */ note?: string }

/** A video saved to the Entertainment watch queue (played in-app via YouTube's privacy-friendly embed). */
export interface Video { id: string; ytId: string; title: string; tag: 'learn' | 'fun'; addedAt: string; watchedAt?: string }

/** A YouTube channel followed in the Entertainment feed. */
export type LegacyTopic = 'sec' | 'per' | 'code';
export type EntList = 'mine' | 'suggested' | 'hidden';
export type EntOrigin = 'pick' | 'suggest' | 'custom';
/** A channel row. `list` missing means 'mine' (rows from before the redesign). Suggested channels are real rows with list 'suggested'. */
export interface Channel { id: string; handle: string; /** YouTube channel id, if known (saves a lookup) */ cid?: string; topic: TopicId | LegacyTopic; sub?: FinSub; name?: string; about?: string; list?: EntList; origin?: EntOrigin }

/** A course (YouTube playlist or website course) in the Entertainment page. id = playlist id, or the slug for kind 'link'. `videos` = [ytId, title, durationSeconds][] (max 500), `videosAt` = ms epoch of that list. */
export type CourseVideo = [string, string, number];
export interface Course {
  id: string; kind: 'playlist' | 'link'; title: string; by?: string; topic: TopicId; sub?: FinSub; list: EntList; origin: EntOrigin;
  url?: string; count?: number; about?: string; videos?: CourseVideo[]; videosAt?: number;
}

/** One entry for the daily "one exercise" minimum (the 1-10 method). Workout-session sets are counted separately, straight from `workouts`. */
export type OneId = 'pullups' | 'dips' | 'pushups' | 'rows' | 'pikes' | 'squats' | 'splits' | 'rdls';
export interface OneLog { id: string; date: ISODate; exercise: OneId; sets: number; reps: number; /** 1-10 */ effort?: number }

/** A small synced setting or progress value (gym plan, mobility ticks, feed preferences...). `value` is a string (usually JSON). */
export interface KV { id: string; value: string }

/** A mood check-in: up to four a day (morning, afternoon, evening, night). Visible to a linked partner. */
export type MoodSlot = 'morning' | 'afternoon' | 'evening' | 'night';
export interface Mood { id: string; /** mood:<date>:<slot> */ date: ISODate; slot: MoodSlot; /** 1 low .. 5 great */ mood: 1 | 2 | 3 | 4 | 5; word?: string; at?: string }
