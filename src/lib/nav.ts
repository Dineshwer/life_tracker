import { useMemo } from 'react';
import { useStore } from '../store';
import { useHiddenTabs } from './tabs';

/* The five sections on the phone's bottom bar (and the order you swipe through them), the pages inside each (shown as tabs at the
   top), and the "Me" pages behind your initial. Each person reorders the bar in Settings (synced kv 'ledger-nav-order'). */

export type SectionId = 'today' | 'gym' | 'us' | 'mind' | 'tasks';
export interface Section { id: SectionId; label: string; pages: { to: string; label: string }[] }
export const SECTIONS: Record<SectionId, Section> = {
  today: { id: 'today', label: 'Today', pages: [{ to: '/today', label: 'Today' }, { to: '/habits', label: 'Habits' }] },
  gym: { id: 'gym', label: 'Gym', pages: [{ to: '/gym', label: 'Gym' }, { to: '/one', label: 'The one' }] },
  us: { id: 'us', label: 'Us', pages: [{ to: '/together', label: 'Together' }] },
  mind: { id: 'mind', label: 'Mind', pages: [{ to: '/entertainment', label: 'Videos' }, { to: '/journal', label: 'Journal' }, { to: '/books', label: 'Books' }] },
  tasks: { id: 'tasks', label: 'Tasks', pages: [{ to: '/tasks', label: 'Tasks' }] },
};
/** Behind your initial at the top of every page. */
export const ME_PAGES = [{ to: '/character', label: 'Character' }, { to: '/rewards', label: 'Rewards' }, { to: '/rejections', label: 'The 1,000' }];
export const DEFAULT_ORDER: SectionId[] = ['today', 'gym', 'us', 'mind', 'tasks'];
export const ORDER_KEY = 'ledger-nav-order';

export function parseOrder(v?: string): SectionId[] {
  let a: unknown = null;
  try { a = JSON.parse(v ?? 'null'); } catch { /* default */ }
  const known = Array.isArray(a) ? (a as unknown[]).filter((x): x is SectionId => typeof x === 'string' && x in SECTIONS) : [];
  const uniq = [...new Set(known)];
  return [...uniq, ...DEFAULT_ORDER.filter((x) => !uniq.includes(x))];
}
export function useNavOrder(): SectionId[] {
  const v = useStore((s) => s.kv.find((k) => k.id === ORDER_KEY)?.value);
  return useMemo(() => parseOrder(v), [v]);
}
export const setNavOrder = (order: SectionId[]) => useStore.getState().setKV(ORDER_KEY, JSON.stringify(parseOrder(JSON.stringify(order))));

/** The sections on the bar, in your order, with only the pages you have not hidden; a section with no visible page is left out. */
export function useSections(): Section[] {
  const order = useNavOrder(); const hidden = useHiddenTabs();
  return useMemo(() => order.map((id) => ({ ...SECTIONS[id], pages: SECTIONS[id].pages.filter((p) => !hidden.includes(p.to)) })).filter((s) => s.pages.length > 0), [order, hidden]);
}
export function useMePages() {
  const hidden = useHiddenTabs();
  return useMemo(() => ME_PAGES.filter((p) => !hidden.includes(p.to)), [hidden]);
}
/** Which section a path belongs to ('me' for the pages behind your initial, null for Settings and lab pages). */
export function sectionOf(path: string): SectionId | 'me' | null {
  for (const s of Object.values(SECTIONS)) if (s.pages.some((p) => p.to === path)) return s.id;
  if (ME_PAGES.some((p) => p.to === path)) return 'me';
  return null;
}
