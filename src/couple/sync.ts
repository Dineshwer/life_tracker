import { supabase } from '../lib/supabase';
import { getDeviceId } from '../sync/runtime';
import { useCouple, resetCouple, resetItems, resetPartner, keyOf, type CoupleItem, type CoupleStatus, type ItemCollection, type PartnerData, type PendingWrite } from './store';

/* Couple sync: every 15 s while the app is visible, on focus and after a shared write.
   1. couple_status()   2. pull_partner (only while linked)   3. push_couple (pending writes)   4. pull_couple.
   Nothing here touches the personal store: personal data stays on the main sync engine. */

interface Row { collection: string; id: string; data: Record<string, unknown>; deleted: boolean; version: number; seq: number; updated_at?: string; author?: string }
const PAGE = 1000;
let uid: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | null = null; let again = false;
let unbind: (() => void) | undefined;
const after = new Set<() => void>();

/** Called after every successful cycle (used for the couple effects: combo XP, reward unlocks...). */
export function onCoupleSynced(fn: () => void): () => void { after.add(fn); return () => { after.delete(fn); }; }

async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('Couple mode needs the cloud (sign in).');
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

const PARTNER_KEYS: Record<string, keyof PartnerData> = { habits: 'habits', habitLogs: 'habitLogs', xp: 'xp', workouts: 'workouts', wake: 'wake', rejections: 'rejections', moods: 'moods', meta: 'meta' };
const idOfPartner = (c: string, it: Record<string, unknown>) => (c === 'wake' ? `wake:${it.date}` : c === 'meta' ? 'settings' : String(it.id));

function applyPartner(rows: Row[]) {
  if (!rows.length) return;
  const p = { ...useCouple.getState().partner } as PartnerData;
  const touched = new Set<keyof PartnerData>();
  for (const r of rows) {
    const k = PARTNER_KEYS[r.collection]; if (!k) continue;
    if (!touched.has(k)) { (p[k] as unknown[]) = [...(p[k] as unknown[])]; touched.add(k); }
    const list = p[k] as Record<string, unknown>[];
    const i = list.findIndex((x) => idOfPartner(r.collection, x) === r.id);
    if (r.deleted) { if (i >= 0) list.splice(i, 1); }
    else if (i >= 0) list[i] = r.data; else list.push(r.data);
  }
  useCouple.setState({ partner: p, partnerCursor: Math.max(useCouple.getState().partnerCursor, ...rows.map((r) => Number(r.seq))) });
}

function applyItems(rows: Row[]) {
  if (!rows.length) return;
  const s = useCouple.getState();
  const waiting = new Set(s.pending.map((p) => keyOf(p.collection, p.id)));
  const items = { ...s.items };
  for (const r of rows) {
    const k = keyOf(r.collection, r.id);
    if (waiting.has(k)) { if (items[k]) items[k] = { ...items[k], version: Math.max(items[k].version, Number(r.version)) }; continue; } // our unsent edit wins locally until pushed
    items[k] = { collection: r.collection as ItemCollection, id: r.id, data: r.data, deleted: r.deleted, version: Number(r.version), author: r.author, updated_at: r.updated_at };
  }
  useCouple.setState({ items, coupleCursor: Math.max(s.coupleCursor, ...rows.map((r) => Number(r.seq))) });
}

async function pushPending() {
  const sent = useCouple.getState().pending.slice(0, 200);
  if (!sent.length) return;
  const base = (p: PendingWrite) => useCouple.getState().items[keyOf(p.collection, p.id)]?.version ?? 0;
  const res = await rpc<{ collection: string; id: string; status: string; row?: Row; reason?: string }[]>('push_couple', {
    p_items: sent.map((p) => ({ collection: p.collection, id: p.id, data: p.data, deleted: p.deleted, base_version: base(p) })), p_device_id: getDeviceId(),
  });
  const s = useCouple.getState(); const items = { ...s.items }; let pending = [...s.pending]; let err: string | null = null;
  res.forEach((r, i) => {
    const p = sent[i]; const k = keyOf(p.collection, p.id);
    pending = pending.filter((x) => x !== p); // a newer local edit of the same item (a different object) stays queued
    if (r.row) {
      const stillQueued = pending.some((x) => x.collection === p.collection && x.id === p.id);
      items[k] = stillQueued ? { ...items[k], version: Number(r.row.version) }
        : { collection: p.collection, id: p.id, data: r.row.data, deleted: r.row.deleted, version: Number(r.row.version), author: r.row.author, updated_at: r.row.updated_at };
    }
    if (r.status === 'rejected') err = r.reason ?? 'A shared change was refused by the server.';
  });
  useCouple.setState({ items, pending, error: err });
}

async function cycle() {
  if (!supabase || !uid) return;
  const st = await rpc<CoupleStatus>('couple_status');
  const s = useCouple.getState();
  useCouple.setState({ status: st });
  if (!st.couple_id) { if (s.partnerFor || s.coupleFor) { resetPartner(null); resetItems(null); } return; }
  if (st.linked) {
    if (s.partnerFor !== st.partner_id) resetPartner(st.partner_id ?? null);
    for (let n = 0; n < 50; n++) {
      const rows = await rpc<Row[]>('pull_partner', { p_after: useCouple.getState().partnerCursor, p_limit: PAGE });
      applyPartner(rows ?? []);
      if (!rows || rows.length < PAGE) break;
    }
  } else if (s.partnerFor) resetPartner(null);
  if (useCouple.getState().coupleFor !== st.couple_id) resetItems(st.couple_id);
  if (st.linked) await pushPending(); else if (useCouple.getState().pending.length) useCouple.setState({ pending: [] });
  for (let n = 0; n < 50; n++) {
    const rows = await rpc<Row[]>('pull_couple', { p_after: useCouple.getState().coupleCursor, p_limit: PAGE });
    applyItems(rows ?? []);
    if (!rows || rows.length < PAGE) break;
  }
  useCouple.setState({ lastSync: new Date().toISOString(), error: useCouple.getState().error });
  after.forEach((f) => { try { f(); } catch (e) { console.warn('[couple] effect failed', e); } });
}

function schedule(ms: number) {
  clearTimeout(timer);
  if (!uid) return;
  timer = setTimeout(() => { void coupleSyncNow(); }, ms);
}

/** Run one cycle now (or right after the one in flight). */
export function coupleSyncNow(): Promise<void> {
  if (running) { again = true; return running; }
  running = (async () => {
    try {
      do { again = false; await cycle(); } while (again);
      useCouple.setState({ error: useCouple.getState().error });
    } catch (e) {
      useCouple.setState({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      running = null;
      schedule(typeof document !== 'undefined' && document.visibilityState === 'hidden' ? 120_000 : 15_000);
    }
  })();
  return running;
}

export function startCouple(userId: string) {
  stopCouple();
  if (useCouple.getState().owner !== userId) resetCouple(userId);
  uid = userId;
  const wake = () => { if (document.visibilityState === 'visible') schedule(150); };
  document.addEventListener('visibilitychange', wake); window.addEventListener('online', wake); window.addEventListener('focus', wake);
  // a shared write is pushed right away (debounced)
  let last = useCouple.getState().pending;
  const unsub = useCouple.subscribe((s) => { if (s.pending !== last) { last = s.pending; if (s.pending.length) schedule(400); } });
  unbind = () => { document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake); window.removeEventListener('focus', wake); unsub(); };
  void coupleSyncNow();
}
export function stopCouple() { unbind?.(); unbind = undefined; clearTimeout(timer); uid = null; }

/* ---------------- linking ---------------- */
export async function createInvite(): Promise<{ code: string; expires_at: string }> {
  const r = await rpc<{ code: string; expires_at: string }>('create_invite');
  await coupleSyncNow(); return r;
}
/** Returns the new status, or throws with a readable message. */
export async function acceptInvite(code: string): Promise<CoupleStatus> {
  const r = await rpc<CoupleStatus & { error?: string }>('accept_invite', { p_code: code });
  if (r.error) throw new Error(r.error);
  await coupleSyncNow(); return r;
}
export async function unlinkCouple(): Promise<CoupleStatus> {
  const r = await rpc<CoupleStatus>('unlink_couple');
  await coupleSyncNow(); return r;
}
export type { CoupleItem };
