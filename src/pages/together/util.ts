import type { ISODate } from '../../types';
import { addDays, fromISO } from '../../lib/dates';
import type { useDuo } from '../../couple/hooks';
import { useCouple, type ItemCollection } from '../../couple/store';

export type Duo = NonNullable<ReturnType<typeof useDuo>>;
/** Everything a Together section needs: who is who, today, the duo numbers, and the shared-item writers. */
export interface Ctx {
  meId: string; partnerId: string; partnerName: string; t: ISODate; d: Duo;
  put: (c: ItemCollection, id: string, data: object) => void;
  del: (c: ItemCollection, id: string) => void;
}
export const writers = () => {
  const s = useCouple.getState();
  return { put: (c: ItemCollection, id: string, data: object) => s.put(c, id, data as Record<string, unknown>), del: s.del };
};

/** First name only, for tight places ("Keneisha" from "Keneisha Ward"). */
export const first = (n: string) => n.trim().split(/\s+/)[0] || n;
export const shortDate = (d: ISODate) => fromISO(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
export const relDay = (d: ISODate, t: ISODate) => (d === t ? 'today' : d === addDays(t, -1) ? 'yesterday' : fromISO(d).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' }));
export const fmtPts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const newId = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

