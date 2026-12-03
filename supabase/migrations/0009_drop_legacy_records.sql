-- 0009: the typed tables (0008) are the only storage. Removes public.records and everything that only served it.
-- Safe to run more than once. Guard: every item public.records ever held must exist in a typed table, in deleted_items or in
-- record_tombstone_floor; otherwise it aborts and drops nothing. Daily snapshots (record_backups) are kept and stay restorable.
do $$
declare q text; n int;
begin
  if to_regclass('public.records') is null then return; end if;   -- already removed
  if to_regclass('public._sync_registry') is null then
    raise exception '0009 needs 0008 (typed tables) first: nothing was dropped';
  end if;
  select string_agg(format('select user_id, %L::text as c, %I::text as id from public.%I', collection, key_col, table_name), ' union all ')
    into q from public._sync_registry;
  execute format($f$
    select count(*) from public.records r
     where not exists (select 1 from (%s) t where t.user_id = r.user_id and t.c = r.collection and t.id = r.id)
       and not exists (select 1 from public.deleted_items d where d.user_id = r.user_id and d.collection = r.collection and d.id = r.id)
       and not exists (select 1 from public.record_tombstone_floor f where f.user_id = r.user_id and f.collection = r.collection and f.id = r.id)$f$, q)
    into n;
  if n > 0 then
    raise exception '% item(s) of public.records have no copy in the typed tables: nothing was dropped', n;
  end if;
end $$;

-- functions that only served public.records (0002, 0003, 0006, 0008's one-off copy check)
drop function if exists public._row_json(public.records);
drop function if exists public._item_valid(text, text, jsonb);
drop function if exists public.verify_migration();
drop table if exists public.migration_skipped;
-- the table itself (its triggers, policies, constraints and realtime membership go with it), then its trigger functions and sequence
drop table if exists public.records;
drop function if exists public.records_before_write();
drop function if exists public._records_frozen();
drop sequence if exists public.records_seq;

-- what is left (the SQL editor shows the last result): expect records_gone = true and every count > 0 for your data
select to_regclass('public.records') is null as records_gone,
       (select count(*) from public.xp_events) as xp_events,
       (select count(*) from public.habit_logs) as habit_logs,
       (select count(*) from public.habits) as habits,
       (select count(*) from public.deleted_items) as deleted_items,
       (select count(*) from public.record_backups) as backups;
