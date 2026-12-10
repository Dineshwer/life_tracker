import { useMemo } from 'react';
import { useStore } from '../store';
import { addDays, today, weekStart } from '../lib/dates';
import { useCouple, itemsOf, type CoupleItem } from './store';
import { COMBO_XP, DEFAULT_LADDER, combos, coupleLevel, coupleXP, duelScore, duoStreak, type DuelType, type Person, type Rescue } from './rules';
import { onCoupleSynced } from './sync';

/* React hooks over the couple cache + the personal store, and the background effects that turn couple events into personal XP. */

export const sinceDate = (iso?: string) => (iso ? iso.slice(0, 10) : today());

export function useMe(): Person {
  const habits = useStore((s) => s.habits); const habitLogs = useStore((s) => s.habitLogs); const xp = useStore((s) => s.xp);
  const name = useStore((s) => s.settings.name);
  const owner = useCouple((s) => s.owner);
  return useMemo(() => ({ id: owner ?? 'me', name, habits, habitLogs, xp }), [owner, name, habits, habitLogs, xp]);
}
export function usePartner(): Person | null {
  const status = useCouple((s) => s.status); const p = useCouple((s) => s.partner);
  return useMemo(() => (status?.linked && status.partner_id ? { id: status.partner_id, name: p.meta[0]?.name || status.partner_name || 'Partner', habits: p.habits, habitLogs: p.habitLogs, xp: p.xp } : null), [status, p]);
}
export function useItems<T = Record<string, unknown>>(c: Parameters<typeof itemsOf>[1]): CoupleItem<T>[] {
  const items = useCouple((s) => s.items);
  return useMemo(() => itemsOf<T>(items, c), [items, c]);
}

/** Everything the Together page and the partner card need, computed once per change. */
export function useDuo() {
  const me = useMe(); const partner = usePartner();
  const status = useCouple((s) => s.status);
  const rescues = useItems<Rescue>('rescues');
  const weeks = useItems<{ duel?: DuelType }>('weeks');
  const t = today();
  return useMemo(() => {
    if (!partner || !status?.since) return null;
    const since = sinceDate(status.since);
    const duo = duoStreak(me, partner, since, t, rescues.map((r) => r.data));
    const wk = weekStart(t);
    const duelType: DuelType = weeks.find((w) => w.id === wk)?.data.duel ?? 'points';
    const duel = duelScore(duelType, me, partner, wk, t, duo);
    const lastWk = addDays(wk, -7);
    const lastType: DuelType = weeks.find((w) => w.id === lastWk)?.data.duel ?? 'points';
    const lastDuel = lastWk >= weekStart(since) ? duelScore(lastType, me, partner, lastWk, addDays(lastWk, 6), duo) : null;
    const xp = coupleXP(me, partner, duo, since);
    return { me, partner, since, duo, duel, duelType, lastDuel, lastType, week: wk, lastWeek: lastWk, xp, level: coupleLevel(xp) };
  }, [me, partner, status, rescues, weeks, t]);
}

/* ---------------- background effects ---------------- */
let wired = false;
/** Turn couple events into personal XP (each phone writes only its own XP; refs make every award happen once), seed the default ladder,
    and record reward unlocks. Runs after every couple sync. */
export function wireCoupleEffects() {
  if (wired) return; wired = true;
  onCoupleSynced(() => {
    const c = useCouple.getState(); const st = c.status; const s = useStore.getState();
    if (!st?.linked || !st.partner_id || !st.since || !c.owner) return;
    const me: Person = { id: c.owner, name: s.settings.name, habits: s.habits, habitLogs: s.habitLogs, xp: s.xp };
    const partner: Person = { id: st.partner_id, name: st.partner_name ?? 'Partner', habits: c.partner.habits, habitLogs: c.partner.habitLogs, xp: c.partner.xp };
    const since = sinceDate(st.since); const t = today();
    const last7 = Array.from({ length: 7 }, (_, i) => addDays(t, -i)).filter((d) => d >= since);
    const has = new Set(s.xp.map((e) => e.ref));
    // combo bonus: the same habit on the same day
    for (const x of combos(me, partner, last7)) {
      const ref = `combo:${x.key}:${x.date}`;
      if (!has.has(ref)) s.addXP({ date: x.date, stat: x.habit.stat, amount: COMBO_XP, reason: `Together: ${x.habit.name}`, ref });
    }
    // shared habits: double XP once both ticked
    const shared = itemsOf<{ name: string; xp: number; stat: 'body' | 'mind' | 'skill' | 'discipline' }>(c.items, 'habits');
    const logs = itemsOf<{ habitId: string; date: string; user: string }>(c.items, 'habitLogs');
    for (const h of shared) for (const d of last7) {
      const mine = logs.some((l) => l.data.habitId === h.id && l.data.date === d && l.data.user === c.owner);
      const theirs = logs.some((l) => l.data.habitId === h.id && l.data.date === d && l.data.user === st.partner_id);
      const ref = `sharedboth:${h.id}:${d}`;
      if (mine && theirs && !has.has(ref)) s.addXP({ date: d, stat: h.data.stat ?? 'discipline', amount: h.data.xp ?? 10, reason: `Done together: ${h.data.name}`, ref });
    }
    // the default reward ladder, once per couple (the partner who links first seeds it)
    if (!Object.values(c.items).some((i) => i.collection === 'rewards')) {
      DEFAULT_LADDER.forEach((r, i) => c.put('rewards', `ladder-${i + 1}`, { title: r.title, at: r.at }));
    }
    // reward unlocks: remember the first time the streak points reached a reward
    const duo = duoStreak(me, partner, since, t, itemsOf<Rescue>(c.items, 'rescues').map((r) => r.data));
    for (const r of itemsOf<{ title: string; at: number; unlockedAt?: string }>(c.items, 'rewards')) {
      if (!r.data.unlockedAt && duo.points >= r.data.at) c.put('rewards', r.id, { ...r.data, unlockedAt: new Date().toISOString() });
    }
  });
}
