import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Habit, HabitLog, ISODate, Mood, Rejection, Settings, WakeLog, Workout, XPEvent } from '../types';

/* Couple-mode cache (this device only; the server is the master).
   - status: from couple_status()
   - partner: the partner's VISIBLE personal data (pull_partner), read-only
   - items:   the couple's shared items (pull_couple / push_couple), with a pending queue so writes survive going offline */

export interface CoupleStatus {
  linked: boolean; couple_id?: string; partner_id?: string; partner_name?: string; since?: string; ended_at?: string | null; archive?: boolean;
  invite?: { code: string; expires_at: string } | null;
}
export interface PartnerData {
  habits: Habit[]; habitLogs: HabitLog[]; xp: XPEvent[]; workouts: Workout[]; wake: WakeLog[]; rejections: Rejection[]; moods: Mood[]; meta: Partial<Settings>[];
}
export type ItemCollection = 'rewards' | 'tasks' | 'habits' | 'habitLogs' | 'cheers' | 'gratitude' | 'challenges' | 'checks' | 'jar' | 'quests' | 'weeks' | 'bets' | 'reviews' | 'rescues';
export interface CoupleItem<T = Record<string, unknown>> { collection: ItemCollection; id: string; data: T; deleted: boolean; version: number; author?: string; updated_at?: string }
export interface PendingWrite { collection: ItemCollection; id: string; data: Record<string, unknown>; deleted: boolean }

const emptyPartner = (): PartnerData => ({ habits: [], habitLogs: [], xp: [], workouts: [], wake: [], rejections: [], moods: [], meta: [] });

interface CoupleState {
  owner: string | null;             // the signed-in user this cache belongs to
  status: CoupleStatus | null;      // null = not loaded yet
  partner: PartnerData; partnerCursor: number; partnerFor: string | null;
  items: Record<string, CoupleItem>; coupleCursor: number; coupleFor: string | null;
  pending: PendingWrite[];
  lastSync: string | null; error: string | null;
  /** write (or delete) a shared item: applied at once, pushed by the couple sync */
  put: (collection: ItemCollection, id: string, data: Record<string, unknown>) => void;
  del: (collection: ItemCollection, id: string) => void;
}

export const keyOf = (c: string, id: string) => `${c}/${id}`;

export const useCouple = create<CoupleState>()(
  persist(
    (set) => ({
      owner: null, status: null,
      partner: emptyPartner(), partnerCursor: 0, partnerFor: null,
      items: {}, coupleCursor: 0, coupleFor: null,
      pending: [], lastSync: null, error: null,
      put: (collection, id, data) => set((s) => {
        const k = keyOf(collection, id); const cur = s.items[k];
        return {
          items: { ...s.items, [k]: { collection, id, data: { ...data, id }, deleted: false, version: cur?.version ?? 0, author: s.owner ?? undefined, updated_at: new Date().toISOString() } },
          pending: [...s.pending.filter((p) => !(p.collection === collection && p.id === id)), { collection, id, data: { ...data, id }, deleted: false }],
        };
      }),
      del: (collection, id) => set((s) => {
        const k = keyOf(collection, id); const cur = s.items[k]; if (!cur) return s;
        return {
          items: { ...s.items, [k]: { ...cur, deleted: true } },
          pending: [...s.pending.filter((p) => !(p.collection === collection && p.id === id)), { collection, id, data: {}, deleted: true }],
        };
      }),
    }),
    {
      name: 'ledger-couple-v1', version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ owner: s.owner, status: s.status, partner: s.partner, partnerCursor: s.partnerCursor, partnerFor: s.partnerFor, items: s.items, coupleCursor: s.coupleCursor, coupleFor: s.coupleFor, pending: s.pending, lastSync: s.lastSync }) as unknown as CoupleState,
    },
  ),
);

/** Clear everything (sign-out, another account signed in, unlinked, or a new couple). */
export function resetCouple(owner: string | null, keepStatus = false) {
  useCouple.setState((s) => ({ owner, status: keepStatus ? s.status : null, partner: emptyPartner(), partnerCursor: 0, partnerFor: null, items: {}, coupleCursor: 0, coupleFor: null, pending: [], lastSync: null, error: null }));
}
export const resetPartner = (forId: string | null) => useCouple.setState({ partner: emptyPartner(), partnerCursor: 0, partnerFor: forId });
export const resetItems = (forId: string | null) => useCouple.setState({ items: {}, coupleCursor: 0, coupleFor: forId, pending: [] });

/** Live items of one collection, newest first by update. */
export function itemsOf<T = Record<string, unknown>>(items: Record<string, CoupleItem>, c: ItemCollection): (CoupleItem<T>)[] {
  return Object.values(items).filter((i) => i.collection === c && !i.deleted).sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '')) as CoupleItem<T>[];
}
export type { ISODate };
