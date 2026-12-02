-- One-off (owner request, 2026-12-02): start the stats fresh on 2026-12-01.
-- Removes, for the single Ledger account, everything dated before 2026-12-01 in:
--   xp (all XP gains and missed-day penalties), habitLogs (habit ticks), wake (wake-up logs).
-- KEPT: gym workouts, body weight/photos, PRs, journal, books, rejections, tasks and everything else.
--
-- Safe to run more than once. Run it in the Supabase SQL Editor.
-- 1. A full snapshot is saved first (record_backups, kind 'pre-restore'), so this can be undone with restore_backup.
-- 2. Rows are turned into tombstones (deleted = true), not hard-deleted: every device pulls the tombstone and drops
--    its local copy. A hard DELETE would leave the copies on the phone, which would push them back.
-- 3. Missed-day penalties for November do not come back: the app's settledThrough date is already past Nov 30.

do $$
declare
  v_uid   uuid;
  v_users int;
  v_n     int;
begin
  select count(*) into v_users from auth.users;
  if v_users <> 1 then
    raise exception 'Expected exactly 1 user, found %. Edit this script to pick the right user_id.', v_users;
  end if;
  select id into v_uid from auth.users;

  perform public._snapshot_user(v_uid, 'pre-restore');

  update public.records
     set deleted = true, data = '{}'::jsonb
   where user_id = v_uid
     and not deleted
     and collection in ('xp', 'habitLogs', 'wake')
     and data ->> 'date' < '2026-12-01';
  get diagnostics v_n = row_count;
  raise notice 'Backup saved. % rows before 2026-12-01 removed (xp, habitLogs, wake).', v_n;
end $$;

-- What is left, per collection (dates should start at 2026-12-01 for xp, habitLogs, wake):
select collection, count(*) as rows, min(data ->> 'date') as first_date
  from public.records
 where not deleted and collection in ('xp', 'habitLogs', 'wake')
 group by collection order by collection;
