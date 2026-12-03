import type { SupabaseClient } from '@supabase/supabase-js';
import type { BackupInfo, PushItem, PushResult, Remote, RemoteRow } from './types';

/* The Supabase implementation of Remote. RLS scopes every query to the signed-in user. */

export class RemoteAuthError extends Error {
  override name = 'AuthError';
  status = 401;
}
interface RpcError { message?: string; code?: string; status?: number; details?: string }

function fail(e: RpcError): never {
  const msg = e.message ?? 'Request failed';
  if (e.status === 401 || e.status === 403 || e.code === 'PGRST301' || /jwt|not authenticated|invalid token/i.test(msg)) throw new RemoteAuthError('Your session expired. Sign in again.');
  if (isMissingFunction(e) || e.code === '42703' || (e.code && /^PGRST20[45]$/.test(e.code)) || /push_records|pull_changes|list_backups|take_backup|restore_backup/.test(msg)) {
    throw new Error('The database upgrade has not been applied yet. Run supabase/apply-all.sql in the Supabase SQL editor. Your changes are kept on this device.');
  }
  const err = new Error(msg) as Error & { code?: string; status?: number };
  err.code = e.code; err.status = e.status;
  throw err;
}

const toRow = (o: RemoteRow): RemoteRow => ({ collection: o.collection, id: o.id, data: o.data, deleted: o.deleted, version: Number(o.version), seq: Number(o.seq), updated_at: o.updated_at, device_id: o.device_id ?? null });

/** The RPC does not exist (database not migrated): PostgREST "function not found" (PGRST202), a 404, or Postgres undefined_function (42883). */
export const isMissingFunction = (e: RpcError): boolean => e.code === 'PGRST202' || e.code === '42883' || e.status === 404;

/* ---- realtime ----
   Data lives in one table per collection plus `deleted_items` (supabase/migrations/0008_typed_tables.sql). Their change events carry columns, not the
   app's JSON, so an event is only a NUDGE: the adapter fetches everything after `seen` through pull_changes (the same rows a pull returns) and hands
   those on. Only INSERT and UPDATE are subscribed: Supabase cannot filter DELETE events by user, so they would hand every user the ids of everyone's
   deleted rows. Nothing is lost by that: an app delete also writes deleted_items (an INSERT or UPDATE). */
export const TYPED_TABLES = ['habits', 'habit_logs', 'tasks', 'routine_blocks', 'workouts', 'body_log', 'journal_entries', 'rewards', 'xp_events', 'books',
  'conversations', 'rejections', 'saved_videos', 'channels', 'courses', 'one_logs', 'wake_log', 'settings', 'preferences', 'deleted_items'];
const NUDGE_MS = 250;

export function createSupabaseRemote(client: SupabaseClient, userIdHint?: string): Remote {
  /* `seen`: the engine's cursor as of its last pull (it pulls from cursor - 50), raised by every row handed out. Nudges fetch everything after it.
     `known`: a real pull has happened; before it, nudges are left to the engine's first pull. */
  let seen = 0; let known = false;
  const fetchRows = async (sinceSeq: number, limit: number): Promise<RemoteRow[]> => {
    const { data, error } = await client.rpc('pull_changes', { p_after: sinceSeq, p_limit: limit });
    if (error) fail(error);
    const rows = ((data ?? []) as RemoteRow[]).map(toRow);
    for (const r of rows) if (r.seq > seen) seen = r.seq;
    return rows;
  };
  return {
    async pull(sinceSeq, limit = 1000) {
      const rows = await fetchRows(sinceSeq, limit);
      if (sinceSeq > seen) seen = sinceSeq;
      known = true;
      return rows;
    },
    async push(items: PushItem[], deviceId: string) {
      const { data, error } = await client.rpc('push_records', { p_items: items, p_device_id: deviceId });
      if (error) fail(error);
      return ((data ?? []) as PushResult[]).map((r) => ({ collection: r.collection, id: r.id, status: r.status, reason: r.reason, row: r.row ? toRow(r.row) : undefined }));
    },
    subscribe(onRow, onStatus) {
      let ch: ReturnType<SupabaseClient['channel']> | undefined; let closed = false;
      let timer: ReturnType<typeof setTimeout> | undefined; let busy = false; let again = false;
      // fetch everything after `seen` and hand it on like realtime rows (debounced, one fetch at a time); on an error, polling recovers
      const catchUp = async () => {
        if (closed || !known) return;
        if (busy) { again = true; return; }
        busy = true;
        try {
          do {
            again = false;
            for (;;) {
              const rows = await fetchRows(seen, 1000);
              if (closed) break;
              for (const r of rows) onRow(r);
              if (rows.length < 1000) break;
            }
          } while (again && !closed);
        } catch { /* offline / auth: the engine's polling and error handling take over */ } finally { busy = false; }
      };
      const nudge = () => { if (timer !== undefined) clearTimeout(timer); timer = setTimeout(() => { timer = undefined; void catchUp(); }, NUDGE_MS); };
      void (async () => {
        let uid = userIdHint;
        if (!uid) { try { uid = (await client.auth.getSession()).data.session?.user.id; } catch { /* ignore */ } }
        if (closed) return;
        if (!uid) { onStatus('down'); return; }
        let c = client.channel(`ledger-${uid}-${Math.random().toString(36).slice(2, 8)}`);
        for (const table of TYPED_TABLES) {
          for (const event of ['INSERT', 'UPDATE'] as const) {
            c = c.on('postgres_changes', { event, schema: 'public', table, filter: `user_id=eq.${uid}` }, nudge);
          }
        }
        ch = c.subscribe((st) => onStatus(st === 'SUBSCRIBED' ? 'live' : 'down'));
      })();
      return () => { closed = true; if (timer !== undefined) clearTimeout(timer); if (ch) void client.removeChannel(ch); };
    },
    async listBackups() {
      const { data, error } = await client.rpc('list_backups', { p_include_safety: false });
      if (error) fail(error);
      return ((data ?? []) as BackupInfo[]).map((b) => ({ taken_on: b.taken_on, row_count: Number(b.row_count) }));
    },
    async takeBackup() {
      const { data, error } = await client.rpc('take_backup');
      if (error) fail(error);
      const b = data as BackupInfo;
      return { taken_on: b.taken_on, row_count: Number(b.row_count) };
    },
    async restoreBackup(takenOn) {
      const { data, error } = await client.rpc('restore_backup', { p_date: takenOn, p_kind: 'daily' });
      if (error) fail(error);
      return Number(data);
    },
  };
}
