-- One-off (owner request, 2026-12-10): reset the owner's stats to zero before couple mode starts.
-- For the owner's account only (by email), removes ALL:
--   xp events (gains and missed-day penalties)  -> XP, levels, streak points start at 0
--   habit logs (habit ticks)                     -> streaks and history start fresh
-- KEPT: habits themselves, tasks, gym workouts, body, journal, books, rejections, wake logs, entertainment, settings, everything else.
--
-- 1. A full snapshot is saved first (record_backups, kind 'pre-restore'), so this can be undone with restore_backup.
-- 2. Every item is deleted through _write_item, which writes a tombstone (deleted_items) with a new seq: every device pulls it
--    and drops its local copy. A plain DELETE would leave the copies on the phone, and they would be pushed back.
-- 3. settled_through stays at yesterday, so missed-day penalties for past days do not come back.
-- Safe to run more than once. Put the account's email in the next line before running (applied 2026-12-10).
select set_config('ledger.reset_email', 'OWNER_EMAIL_HERE', false);
do $$
declare v_uid uuid; r record; n_xp int := 0; n_logs int := 0;
begin
  select id into v_uid from auth.users where email = current_setting('ledger.reset_email');
  if v_uid is null then raise exception 'owner account not found'; end if;
  perform public._snapshot_user(v_uid, 'pre-restore');
  for r in select id from public.xp_events where user_id = v_uid loop
    perform public._write_item(v_uid, 'xp', r.id, '{}'::jsonb, true, 'admin-reset'); n_xp := n_xp + 1;
  end loop;
  for r in select id from public.habit_logs where user_id = v_uid loop
    perform public._write_item(v_uid, 'habitLogs', r.id, '{}'::jsonb, true, 'admin-reset'); n_logs := n_logs + 1;
  end loop;
  raise notice 'Snapshot saved. Removed % XP events and % habit logs.', n_xp, n_logs;
end $$;

select (select count(*) from public.xp_events x join auth.users u on u.id = x.user_id where u.email = current_setting('ledger.reset_email')) as xp_left,
       (select count(*) from public.habit_logs l join auth.users u on u.id = l.user_id where u.email = current_setting('ledger.reset_email')) as logs_left,
       (select count(*) from public.rejections r join auth.users u on u.id = r.user_id where u.email = current_setting('ledger.reset_email')) as rejections_kept,
       (select count(*) from public.workouts w join auth.users u on u.id = w.user_id where u.email = current_setting('ledger.reset_email')) as workouts_kept,
       (select count(*) from public.journal_entries j join auth.users u on u.id = j.user_id where u.email = current_setting('ledger.reset_email')) as journal_kept;
