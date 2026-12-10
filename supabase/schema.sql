-- Ledger: CURRENT FULL SCHEMA (identical to apply-all.sql below). Idempotent. Ends on the typed tables (0008) with public.records removed (0009), plus couple mode (0010).

-- Ledger: ALL migrations in order (0001..0010), idempotent. Paste into Supabase -> SQL Editor -> Run. Safe to re-run.

-- ======== migrations/0001_init.sql ========
-- 0001: the original table (kept for history; 0002 upgrades it)
create table if not exists public.records (
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  collection text        not null,
  id         text        not null,
  data       jsonb       not null default '{}'::jsonb,
  deleted    boolean     not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, collection, id)
);
create index if not exists records_user_updated on public.records (user_id, updated_at);
alter table public.records enable row level security;
drop policy if exists "own rows" on public.records;
create policy "own rows" on public.records for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ======== migrations/0002_records_upgrade.sql ========
-- 0002: upgrade public.records in place (no rows are lost) for versioned, cursor-based sync.
--   * new columns: version, seq, created_at, device_id          (existing rows are backfilled)
--   * seq / updated_at / version are SERVER-OWNED, set by a BEFORE trigger (clients can never choose them)
--   * CHECK constraints: collection allow-list, id length, data is an object, size limits
--   * writes are closed to clients (privileges revoked); they go through push_records() (0003)
--   * realtime publication
-- Idempotent: safe to run any number of times.

create sequence if not exists public.records_seq;

-- 1. columns -----------------------------------------------------------------------------------------------------
alter table public.records add column if not exists version   bigint not null default 1;
alter table public.records add column if not exists seq       bigint;
alter table public.records add column if not exists created_at timestamptz;
alter table public.records add column if not exists device_id text;

-- created_at: best available value for old rows is their last update time.
update public.records set created_at = updated_at where created_at is null;
alter table public.records alter column created_at set default now();
alter table public.records alter column created_at set not null;

-- 2. backfill seq in updated_at order (only rows that have none; the trigger below is created AFTER this) ----------
do $$
begin
  if exists (select 1 from public.records where seq is null) then
    with ordered as (
      select user_id, collection, id,
             row_number() over (order by updated_at, user_id, collection, id) as rn
      from public.records where seq is null
    ), base as (select coalesce(max(seq), 0) as b from public.records)
    update public.records r
       set seq = base.b + ordered.rn
      from ordered, base
     where r.user_id = ordered.user_id and r.collection = ordered.collection and r.id = ordered.id;
  end if;
  -- the sequence must continue after the highest seq in use
  if exists (select 1 from public.records) then
    perform setval('public.records_seq',
                   greatest((select max(seq) from public.records), (select last_value from public.records_seq)));
  end if;
end $$;

alter table public.records alter column seq drop default;   -- the trigger below is the only source of seq
alter table public.records alter column seq set not null;
alter sequence public.records_seq owned by public.records.seq;

-- Pull path: select * from records where seq > :cursor order by seq limit :n   (RLS adds user_id = auth.uid()).
create unique index if not exists records_user_seq on public.records (user_id, seq);
drop index if exists public.records_user_updated;   -- superseded by records_user_seq

-- 3. make existing rows satisfy the new constraints where we safely can ------------------------------------------
-- Tombstones carry no information; shrink any fat ones so the tombstone-size check can be validated.
update public.records set data = '{}'::jsonb where deleted and octet_length(data::text) > 1024;

-- 4. constraints. Added NOT VALID (enforced for every new/changed row immediately), then VALIDATEd against existing
--    rows. If some legacy row violates a rule we do NOT fail the migration: the constraint stays NOT VALID
--    (still enforcing new writes) and a NOTICE names it so the owner can inspect: see README "Constraint report".
do $$
declare
  c record;
begin
  -- the size limit was raised from 524288 to 600000 bytes: replace the older definition if present
  if exists (select 1 from pg_constraint where conrelid = 'public.records'::regclass and conname = 'records_data_size'
             and pg_get_constraintdef(oid) not like '%600000%') then
    alter table public.records drop constraint records_data_size;
  end if;
  for c in
    select * from (values
      ('records_collection_ok', $c$check (collection in ('habits','habitLogs','tasks','blocks','workouts','body','journal','rewards','xp','books','conversations','rejections','videos','channels','oneLogs','kv','wake','meta'))$c$),
      ('records_id_len_ok',     $c$check (char_length(id) between 1 and 200)$c$),
      ('records_data_object',   $c$check (jsonb_typeof(data) = 'object')$c$),
      ('records_data_size',     $c$check (octet_length(data::text) <= 600000)$c$),
      ('records_tombstone_small', $c$check (not deleted or octet_length(data::text) <= 1024)$c$),
      ('records_version_pos',   $c$check (version >= 1)$c$)
    ) as t(name, def)
  loop
    if not exists (select 1 from pg_constraint
                   where conrelid = 'public.records'::regclass and conname = c.name) then
      execute format('alter table public.records add constraint %I %s not valid', c.name, c.def);
    end if;
    begin
      execute format('alter table public.records validate constraint %I', c.name);
    exception when check_violation then
      raise notice 'constraint % left NOT VALID: legacy rows violate it (new writes are still checked)', c.name;
    end;
  end loop;
end $$;

-- 4b. version floor for purged tombstones. When purge_tombstones() deletes an old tombstone it records the item's last version
-- here; if the same id is ever created again, its first version is floor + 1, so a stale device still holding the old
-- base_version gets a 'conflict' instead of silently overwriting the new item.
create table if not exists public.record_tombstone_floor (
  user_id    uuid   not null references auth.users(id) on delete cascade,
  collection text   not null,
  id         text   not null,
  version    bigint not null,
  primary key (user_id, collection, id)
);
alter table public.record_tombstone_floor enable row level security;   -- no policies: clients cannot read or write it
revoke all on public.record_tombstone_floor from public, anon, authenticated;

-- 5. trigger: the server owns seq, updated_at and version ----------------------------------------------------------
-- Every insert/update gets a fresh seq (pulls use seq > cursor), the server clock, and version = old + 1.
-- This holds even for a manual UPDATE in the SQL editor, so versioning cannot be bypassed by accident.
create or replace function public.records_before_write() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.seq        := nextval('public.records_seq');
  new.updated_at := clock_timestamp();
  if tg_op = 'INSERT' then
    new.version    := 1 + coalesce((select f.version from public.record_tombstone_floor f
                                     where f.user_id = new.user_id and f.collection = new.collection and f.id = new.id), 0);
    new.created_at := coalesce(new.created_at, now());
  else
    new.version    := old.version + 1;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;

drop trigger if exists records_before_write on public.records;
create trigger records_before_write before insert or update on public.records
  for each row execute function public.records_before_write();

-- 6. access control ----------------------------------------------------------------------------------------------
-- Design: clients may only SELECT (RLS: own rows). INSERT/UPDATE/DELETE privileges are revoked, so the only write path is
-- the SECURITY DEFINER function push_records(), which checks auth.uid() itself and applies optimistic concurrency.
alter table public.records enable row level security;
revoke all on public.records from public, anon, authenticated;
-- sequences: Supabase default privileges would otherwise hand USAGE (nextval) to clients
do $$
declare s record;
begin
  for s in select quote_ident(schemaname) || '.' || quote_ident(sequencename) as q from pg_sequences where schemaname = 'public' loop
    execute 'revoke all on sequence ' || s.q || ' from public, anon, authenticated';
  end loop;
end $$;
grant select on public.records to authenticated;

drop policy if exists "own rows" on public.records;          -- the old FOR ALL policy from 0001
drop policy if exists "records select own" on public.records;
create policy "records select own" on public.records for select to authenticated
  using (auth.uid() = user_id);

-- 7. realtime ------------------------------------------------------------------------------------------------------
-- Realtime only needs the new row (UPDATE/INSERT carry it in full; the primary key includes user_id for DELETE), so the
-- default replica identity is enough: no REPLICA IDENTITY FULL (it would double WAL for large rows).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'records') then
    alter publication supabase_realtime add table public.records;
  end if;
end $$;

-- ======== migrations/0003_push_records.sql ========
-- 0003: the single write path. public.push_records(p_items jsonb, p_device_id text) -> jsonb
-- SECURITY DEFINER on purpose (see 0002 section 6): direct writes are revoked, the function enforces auth.uid() itself and
-- every statement below is filtered by user_id = v_uid, so it can only touch the caller's rows.
--
-- p_items: JSON array (max 500) of {collection, id, data, deleted, base_version}
-- returns: JSON array, same order: {collection, id, status, row?, reason?}
--   status 'ok'       written; row = new canonical row
--   status 'conflict' NOT written; row = server's current row (base_version != current version, incl. base 0 on existing)
--   status 'gone'     base_version > 0 but the item does not exist (tombstone purged); no row
--   status 'rejected' invalid item (reason says why); no row
--   row = {collection,id,data,deleted,version,seq,updated_at,device_id}
-- Tombstones (deleted = true) are stored with data = {} whatever the client sent.
--
-- Concurrency: a per-user advisory transaction lock serialises that user's writers, so seq values are committed in
-- increasing order (a pull cursor can never skip a row that commits late) and two simultaneous pushes of the same item
-- cannot both succeed; each row is also locked FOR UPDATE as a second line of defence.
-- Each item runs in its own sub-transaction (BEGIN ... EXCEPTION): one invalid item never aborts the batch. Non-validation
-- errors (not LD001/22xxx/23xxx) abort the whole call so the client retries.

create or replace function public._row_json(r public.records) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select jsonb_build_object('collection', r.collection, 'id', r.id, 'data', r.data, 'deleted', r.deleted,
                            'version', r.version, 'seq', r.seq, 'updated_at', r.updated_at, 'device_id', r.device_id)
$$;

create or replace function public.push_records(p_items jsonb, p_device_id text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid     uuid := auth.uid();
  v_n       int;
  v_i       int;
  v_item    jsonb;
  v_out     jsonb := '[]'::jsonb;
  v_coll    text;
  v_id      text;
  v_data    jsonb;
  v_deleted boolean;
  v_base    bigint;
  v_dev     text := left(p_device_id, 100);
  v_status  text;
  v_reason  text;
  r         public.records;
  v_row     jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items must be a JSON array' using errcode = '22023';
  end if;
  v_n := jsonb_array_length(p_items);
  if v_n > 500 then
    raise exception 'batch too large: % items (max 500)', v_n using errcode = '54000';
  end if;
  if v_n = 0 then return '[]'::jsonb; end if;

  perform pg_advisory_xact_lock(hashtextextended('ledger:records:' || v_uid::text, 0));

  for v_i in 0 .. v_n - 1 loop
    v_item := p_items -> v_i;
    v_coll := null; v_id := null; v_status := null; v_reason := null; v_row := null;
    begin
      if jsonb_typeof(v_item) <> 'object' then
        raise exception 'item is not an object' using errcode = 'LD001';
      end if;
      if jsonb_typeof(v_item -> 'collection') = 'string' then v_coll := v_item ->> 'collection'; end if;
      if jsonb_typeof(v_item -> 'id') = 'string' then v_id := v_item ->> 'id'; end if;

      -- validation (the CHECK constraints are the backstop; these give friendly reasons)
      if v_coll is null or v_coll not in ('habits','habitLogs','tasks','blocks','workouts','body','journal','rewards','xp',
                                          'books','conversations','rejections','videos','channels','oneLogs','kv','wake','meta') then
        raise exception 'unknown collection' using errcode = 'LD001';
      end if;
      if v_id is null or char_length(v_id) < 1 or char_length(v_id) > 200 or v_id ~ '[[:cntrl:]]' then
        raise exception 'invalid id (1..200 chars, no control characters)' using errcode = 'LD001';
      end if;
      if jsonb_typeof(v_item -> 'base_version') is distinct from 'number'
         or (v_item ->> 'base_version') !~ '^[0-9]+$' then
        raise exception 'base_version must be a non-negative integer' using errcode = 'LD001';
      end if;
      v_base := (v_item ->> 'base_version')::bigint;
      if not (v_item ? 'deleted') or jsonb_typeof(v_item -> 'deleted') = 'null' then
        v_deleted := false;                                   -- missing key defaults to false
      elsif jsonb_typeof(v_item -> 'deleted') = 'boolean' then
        v_deleted := (v_item ->> 'deleted')::boolean;
      else
        raise exception 'deleted must be a boolean' using errcode = 'LD001';
      end if;
      if v_deleted then
        v_data := '{}'::jsonb;
      else
        v_data := v_item -> 'data';
        if jsonb_typeof(v_data) is distinct from 'object' then
          raise exception 'data must be a JSON object' using errcode = 'LD001';
        end if;
        if octet_length(v_data::text) > 600000 then
          raise exception 'data too large (% bytes, max 600000)', octet_length(v_data::text) using errcode = 'LD001';
        end if;
      end if;

      -- optimistic concurrency
      select * into r from public.records
       where user_id = v_uid and collection = v_coll and id = v_id for update;

      if not found then
        if v_base = 0 then
          insert into public.records (user_id, collection, id, data, deleted, device_id)
          values (v_uid, v_coll, v_id, v_data, v_deleted, v_dev) returning * into r;
          v_status := 'ok'; v_row := public._row_json(r);
        else
          v_status := 'gone';
        end if;
      elsif r.version = v_base then
        update public.records
           set data = v_data, deleted = v_deleted, device_id = coalesce(v_dev, device_id)
         where user_id = v_uid and collection = v_coll and id = v_id returning * into r;
        v_status := 'ok'; v_row := public._row_json(r);
      else
        v_status := 'conflict'; v_row := public._row_json(r);
      end if;
    exception when others then
      -- Only validation-class errors mean "this item is invalid, do not retry": our own LD001, data exceptions (22xxx) and
      -- integrity/CHECK violations (23xxx). Anything else (serialization failure, lock timeout, disk, ...) is transient:
      -- re-raise so the whole call fails and the client retries with backoff.
      if sqlstate = 'LD001' or sqlstate like '22%' or sqlstate like '23%' then
        v_status := 'rejected';
        v_reason := sqlerrm;
        v_row := null;
      else
        raise;
      end if;
    end;

    v_out := v_out || jsonb_build_array(
      jsonb_build_object('collection', v_coll, 'id', v_id, 'status', v_status)
      || case when v_row is not null then jsonb_build_object('row', v_row) else '{}'::jsonb end
      || case when v_reason is not null then jsonb_build_object('reason', v_reason) else '{}'::jsonb end);
  end loop;
  return v_out;
end $$;

revoke all on function public._row_json(public.records) from public, anon, authenticated;
revoke all on function public.push_records(jsonb, text) from public, anon, authenticated;
grant execute on function public.push_records(jsonb, text) to authenticated;

-- ======== migrations/0004_backups.sql ========
-- 0004: server-side backups (daily snapshots, restore, retention, tombstone purge, pg_cron schedule).
-- Snapshots hold LIVE rows only (deleted = false). 'daily' = one per user per UTC day (upserted);
-- 'pre-restore' = safety copy taken automatically before every restore (many per day allowed). Both kept 14 days.
-- Deviation from the brief: surrogate id primary key + kind column instead of PK (user_id, taken_on), so safety copies never
-- collide with, or overwrite, each other or the daily snapshot.

create table if not exists public.record_backups (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  taken_on   date not null,
  kind       text not null default 'daily' check (kind in ('daily', 'pre-restore')),
  payload    jsonb not null,           -- [{collection,id,data,version}, ...]
  row_count  int  not null,
  created_at timestamptz not null default now()
);
create unique index if not exists record_backups_daily on public.record_backups (user_id, taken_on) where kind = 'daily';
create index if not exists record_backups_user_on on public.record_backups (user_id, taken_on);

alter table public.record_backups enable row level security;
revoke all on public.record_backups from public, anon, authenticated;
grant select on public.record_backups to authenticated;
drop policy if exists "backups select own" on public.record_backups;
create policy "backups select own" on public.record_backups for select to authenticated
  using (auth.uid() = user_id);

-- Internal: does an item satisfy the table's CHECK rules? (used by restore to skip legacy-invalid snapshot rows)
create or replace function public._item_valid(p_collection text, p_id text, p_data jsonb) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select p_collection in ('habits','habitLogs','tasks','blocks','workouts','body','journal','rewards','xp','books','conversations',
                          'rejections','videos','channels','oneLogs','kv','wake','meta')
     and char_length(p_id) between 1 and 200
     and jsonb_typeof(p_data) = 'object'
     and octet_length(p_data::text) <= 600000
$$;

-- Internal: snapshot one user's live rows. Not callable by clients.
create or replace function public._snapshot_user(p_uid uuid, p_kind text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_payload jsonb;
  v_count   int;
  v_day     date := (now() at time zone 'utc')::date;
  v_old     int;
begin
  select coalesce(jsonb_agg(jsonb_build_object('collection', collection, 'id', id, 'data', data, 'version', version)
                            order by collection, id), '[]'::jsonb),
         count(*)
    into v_payload, v_count
    from public.records where user_id = p_uid and not deleted;

  if p_kind = 'daily' then
    -- Guard: never replace today's good snapshot with a much smaller one (e.g. a buggy client mass-deleted, then snapshots).
    -- If the new snapshot has < 80% of the existing row_count, keep the existing one.
    select b.row_count into v_old from public.record_backups b
     where b.user_id = p_uid and b.taken_on = v_day and b.kind = 'daily';
    if found and v_count < v_old * 0.8 then
      return jsonb_build_object('taken_on', v_day, 'row_count', v_old, 'throttled', true);
    end if;
    insert into public.record_backups (user_id, taken_on, kind, payload, row_count, created_at)
    values (p_uid, v_day, 'daily', v_payload, v_count, clock_timestamp())
    on conflict (user_id, taken_on) where kind = 'daily'
    do update set payload = excluded.payload, row_count = excluded.row_count, created_at = excluded.created_at;
  else
    insert into public.record_backups (user_id, taken_on, kind, payload, row_count, created_at)
    values (p_uid, v_day, p_kind, v_payload, v_count, clock_timestamp());
  end if;
  return jsonb_build_object('taken_on', v_day, 'row_count', v_count);
end $$;

-- take_backup() -> {taken_on, row_count[, throttled]}. At most once per 10 minutes per user: inside the window it does not
-- snapshot again and returns the existing one with throttled = true (not an error).
create or replace function public.take_backup() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  b     public.record_backups;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ledger:records:' || v_uid::text, 0));
  -- retention without pg_cron: drop this user's expired snapshots whenever they take one
  delete from public.record_backups where user_id = v_uid and taken_on < (now() at time zone 'utc')::date - 14;
  select * into b from public.record_backups
   where user_id = v_uid and kind = 'daily' and created_at > now() - interval '10 minutes'
   order by created_at desc limit 1;
  if found then
    return jsonb_build_object('taken_on', b.taken_on, 'row_count', b.row_count, 'throttled', true);
  end if;
  return public._snapshot_user(v_uid, 'daily');
end $$;

-- list_backups([include_safety]) -> rows, newest first. Daily snapshots only unless p_include_safety = true.
create or replace function public.list_backups(p_include_safety boolean default false)
returns table (taken_on date, row_count int, kind text, created_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select b.taken_on, b.row_count, b.kind, b.created_at
    from public.record_backups b
   where b.user_id = auth.uid() and (p_include_safety or b.kind = 'daily')
   order by b.taken_on desc, b.created_at desc
$$;

-- restore_backup(date[, kind]) -> number of rows touched.
-- 1. a 'pre-restore' safety snapshot of the current live rows is taken first (itself restorable via p_kind = 'pre-restore');
-- 2. live rows missing from the snapshot become tombstones; snapshot rows are upserted (resurrecting tombstones);
-- every touched row gets a new seq and version+1 (via the trigger) so all devices converge on the next pull.
-- Rows whose live content already equals the snapshot are left untouched (no needless version churn / conflicts).
create or replace function public.restore_backup(p_date date, p_kind text default 'daily') returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid     uuid := auth.uid();
  v_payload jsonb;
  n1        int;
  n2        int;
  v_skipped int;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ledger:records:' || v_uid::text, 0));
  select payload into v_payload from public.record_backups
   where user_id = v_uid and taken_on = p_date and kind = p_kind
   order by created_at desc limit 1;
  if not found then
    raise exception 'no % backup for %', p_kind, p_date using errcode = 'P0002';
  end if;

  perform public._snapshot_user(v_uid, 'pre-restore');

  -- Snapshot entries that cannot be written back (legacy rows that violate the table constraints) are skipped, not fatal.
  select count(*) into v_skipped from jsonb_array_elements(v_payload) e
   where not public._item_valid(e ->> 'collection', e ->> 'id', e -> 'data');
  if v_skipped > 0 then
    raise notice 'restore_backup: skipped % legacy-invalid row(s) of the snapshot', v_skipped;
  end if;

  -- snapshot as a materialised set so the anti-join is a hash join (not one jsonb scan per row)
  with snap as materialized (
    select e ->> 'collection' as collection, e ->> 'id' as id from jsonb_array_elements(v_payload) e
  )
  update public.records r set deleted = true, data = '{}'::jsonb, device_id = 'restore'
   where r.user_id = v_uid and not r.deleted
     and public._item_valid(r.collection, r.id, '{}'::jsonb)   -- leave rows already violating constraints alone
     and not exists (select 1 from snap s where s.collection = r.collection and s.id = r.id);
  get diagnostics n1 = row_count;

  insert into public.records (user_id, collection, id, data, deleted, device_id)
  select v_uid, e ->> 'collection', e ->> 'id', e -> 'data', false, 'restore'
    from jsonb_array_elements(v_payload) e
   where public._item_valid(e ->> 'collection', e ->> 'id', e -> 'data')
  on conflict (user_id, collection, id) do update
     set data = excluded.data, deleted = false, device_id = 'restore'
   where public.records.deleted or public.records.data is distinct from excluded.data;
  get diagnostics n2 = row_count;

  return n1 + n2;
end $$;

-- run_nightly_backup() -> number of users backed up. For pg_cron / service role only. Also applies the 14-day retention.
create or replace function public.run_nightly_backup() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  u uuid;
  n int := 0;
begin
  for u in select distinct user_id from public.records where not deleted loop
    begin
      perform public._snapshot_user(u, 'daily');
      n := n + 1;
    exception when others then
      raise warning 'nightly backup failed for %: %', u, sqlerrm;
    end;
  end loop;
  delete from public.record_backups where taken_on < (now() at time zone 'utc')::date - 14;
  return n;
end $$;

-- purge_tombstones() -> rows deleted. Removes tombstones older than 90 days, but only once a daily snapshot taken AFTER the
-- deletion exists (so the item is already absent from a backup). A device that missed the deletion gets 'gone' on its next push.
create or replace function public.purge_tombstones() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  -- remember each purged item's last version (see record_tombstone_floor in 0002), then delete in the same statement
  with gone as (
    delete from public.records r
     where r.deleted and r.updated_at < now() - interval '90 days'
       and exists (select 1 from public.record_backups b
                    where b.user_id = r.user_id and b.kind = 'daily' and b.created_at > r.updated_at)
    returning r.user_id, r.collection, r.id, r.version
  ), floor as (
    insert into public.record_tombstone_floor (user_id, collection, id, version)
    select user_id, collection, id, version from gone
    on conflict (user_id, collection, id) do update set version = greatest(public.record_tombstone_floor.version, excluded.version)
    returning 1
  )
  select count(*) into n from gone;
  return n;
end $$;

-- privileges: clients get take/list/restore; the maintenance jobs are for cron / service_role only.
revoke all on function public._snapshot_user(uuid, text) from public, anon, authenticated;
revoke all on function public._item_valid(text, text, jsonb) from public, anon, authenticated;
revoke all on function public.take_backup() from public, anon, authenticated;
revoke all on function public.list_backups(boolean) from public, anon, authenticated;
revoke all on function public.restore_backup(date, text) from public, anon, authenticated;
revoke all on function public.run_nightly_backup() from public, anon, authenticated;
revoke all on function public.purge_tombstones() from public, anon, authenticated;
grant execute on function public.take_backup() to authenticated;
grant execute on function public.list_backups(boolean) to authenticated;
grant execute on function public.restore_backup(date, text) to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.run_nightly_backup() to service_role;
    grant execute on function public.purge_tombstones() to service_role;
  end if;
end $$;

-- pg_cron (optional: Dashboard -> Database -> Extensions -> pg_cron). If the extension is not enabled this block does nothing;
-- enable it and re-run this file (or apply-all.sql) to create the schedules. Re-running re-creates them (unschedule first).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'ledger-nightly-backup') then
      perform cron.unschedule('ledger-nightly-backup');
    end if;
    if exists (select 1 from cron.job where jobname = 'ledger-purge-tombstones') then
      perform cron.unschedule('ledger-purge-tombstones');
    end if;
    perform cron.schedule('ledger-nightly-backup', '15 3 * * *', 'select public.run_nightly_backup()');
    perform cron.schedule('ledger-purge-tombstones', '45 3 * * 0', 'select public.purge_tombstones()');
  end if;
end $$;

-- ======== migrations/0006_courses_collection.sql ========
-- 0006: add the 'courses' collection to EVERY collection allow-list: the CHECK constraint, push_records, _item_valid.
-- Run this BEFORE deploying an app version that syncs 'courses' (the engine treats an unknown collection as a permanent 'rejected').
-- Idempotent; existing rows are untouched. The function bodies below are the 0003/0004 ones with only the list changed.

-- 1. CHECK constraint: replace the old definition (without 'courses'); NOT VALID first, then VALIDATE (tolerant, like 0002).
do $$
begin
  if exists (select 1 from pg_constraint where conrelid = 'public.records'::regclass and conname = 'records_collection_ok'
             and pg_get_constraintdef(oid) not like '%''courses''%') then
    alter table public.records drop constraint records_collection_ok;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.records'::regclass and conname = 'records_collection_ok') then
    alter table public.records add constraint records_collection_ok
      check (collection in ('habits','habitLogs','tasks','blocks','workouts','body','journal','rewards','xp','books','conversations','rejections','videos','channels','oneLogs','kv','wake','meta','courses')) not valid;
  end if;
  begin
    alter table public.records validate constraint records_collection_ok;
  exception when check_violation then
    raise notice 'constraint records_collection_ok left NOT VALID: legacy rows violate it (new writes are still checked)';
  end;
end $$;

-- 2. push_records (from 0003)
create or replace function public.push_records(p_items jsonb, p_device_id text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid     uuid := auth.uid();
  v_n       int;
  v_i       int;
  v_item    jsonb;
  v_out     jsonb := '[]'::jsonb;
  v_coll    text;
  v_id      text;
  v_data    jsonb;
  v_deleted boolean;
  v_base    bigint;
  v_dev     text := left(p_device_id, 100);
  v_status  text;
  v_reason  text;
  r         public.records;
  v_row     jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'p_items must be a JSON array' using errcode = '22023';
  end if;
  v_n := jsonb_array_length(p_items);
  if v_n > 500 then
    raise exception 'batch too large: % items (max 500)', v_n using errcode = '54000';
  end if;
  if v_n = 0 then return '[]'::jsonb; end if;

  perform pg_advisory_xact_lock(hashtextextended('ledger:records:' || v_uid::text, 0));

  for v_i in 0 .. v_n - 1 loop
    v_item := p_items -> v_i;
    v_coll := null; v_id := null; v_status := null; v_reason := null; v_row := null;
    begin
      if jsonb_typeof(v_item) <> 'object' then
        raise exception 'item is not an object' using errcode = 'LD001';
      end if;
      if jsonb_typeof(v_item -> 'collection') = 'string' then v_coll := v_item ->> 'collection'; end if;
      if jsonb_typeof(v_item -> 'id') = 'string' then v_id := v_item ->> 'id'; end if;

      -- validation (the CHECK constraints are the backstop; these give friendly reasons)
      if v_coll is null or v_coll not in ('habits','habitLogs','tasks','blocks','workouts','body','journal','rewards','xp',
                                          'books','conversations','rejections','videos','channels','oneLogs','kv','wake','meta','courses') then
        raise exception 'unknown collection' using errcode = 'LD001';
      end if;
      if v_id is null or char_length(v_id) < 1 or char_length(v_id) > 200 or v_id ~ '[[:cntrl:]]' then
        raise exception 'invalid id (1..200 chars, no control characters)' using errcode = 'LD001';
      end if;
      if jsonb_typeof(v_item -> 'base_version') is distinct from 'number'
         or (v_item ->> 'base_version') !~ '^[0-9]+$' then
        raise exception 'base_version must be a non-negative integer' using errcode = 'LD001';
      end if;
      v_base := (v_item ->> 'base_version')::bigint;
      if not (v_item ? 'deleted') or jsonb_typeof(v_item -> 'deleted') = 'null' then
        v_deleted := false;                                   -- missing key defaults to false
      elsif jsonb_typeof(v_item -> 'deleted') = 'boolean' then
        v_deleted := (v_item ->> 'deleted')::boolean;
      else
        raise exception 'deleted must be a boolean' using errcode = 'LD001';
      end if;
      if v_deleted then
        v_data := '{}'::jsonb;
      else
        v_data := v_item -> 'data';
        if jsonb_typeof(v_data) is distinct from 'object' then
          raise exception 'data must be a JSON object' using errcode = 'LD001';
        end if;
        if octet_length(v_data::text) > 600000 then
          raise exception 'data too large (% bytes, max 600000)', octet_length(v_data::text) using errcode = 'LD001';
        end if;
      end if;

      -- optimistic concurrency
      select * into r from public.records
       where user_id = v_uid and collection = v_coll and id = v_id for update;

      if not found then
        if v_base = 0 then
          insert into public.records (user_id, collection, id, data, deleted, device_id)
          values (v_uid, v_coll, v_id, v_data, v_deleted, v_dev) returning * into r;
          v_status := 'ok'; v_row := public._row_json(r);
        else
          v_status := 'gone';
        end if;
      elsif r.version = v_base then
        update public.records
           set data = v_data, deleted = v_deleted, device_id = coalesce(v_dev, device_id)
         where user_id = v_uid and collection = v_coll and id = v_id returning * into r;
        v_status := 'ok'; v_row := public._row_json(r);
      else
        v_status := 'conflict'; v_row := public._row_json(r);
      end if;
    exception when others then
      -- Only validation-class errors mean "this item is invalid, do not retry": our own LD001, data exceptions (22xxx) and
      -- integrity/CHECK violations (23xxx). Anything else (serialization failure, lock timeout, disk, ...) is transient:
      -- re-raise so the whole call fails and the client retries with backoff.
      if sqlstate = 'LD001' or sqlstate like '22%' or sqlstate like '23%' then
        v_status := 'rejected';
        v_reason := sqlerrm;
        v_row := null;
      else
        raise;
      end if;
    end;

    v_out := v_out || jsonb_build_array(
      jsonb_build_object('collection', v_coll, 'id', v_id, 'status', v_status)
      || case when v_row is not null then jsonb_build_object('row', v_row) else '{}'::jsonb end
      || case when v_reason is not null then jsonb_build_object('reason', v_reason) else '{}'::jsonb end);
  end loop;
  return v_out;
end $$;

revoke all on function public.push_records(jsonb, text) from public, anon, authenticated;
grant execute on function public.push_records(jsonb, text) to authenticated;

-- 3. _item_valid (from 0004; used by restore_backup)
create or replace function public._item_valid(p_collection text, p_id text, p_data jsonb) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select p_collection in ('habits','habitLogs','tasks','blocks','workouts','body','journal','rewards','xp','books','conversations',
                          'rejections','videos','channels','oneLogs','kv','wake','meta','courses')
     and char_length(p_id) between 1 and 200
     and jsonb_typeof(p_data) = 'object'
     and octet_length(p_data::text) <= 600000
$$;

revoke all on function public._item_valid(text, text, jsonb) from public, anon, authenticated;

-- ======== migrations/0007_report.sql ========
-- 0005: read-only post-migration report. The SQL editor shows the result of the LAST statement, so apply-all.sql ends with this.
-- Look for: every constraint 'validated' (otherwise legacy rows violate it, see README), rows == distinct seq, min version >= 1.
select 'constraint' as check, c.conname::text as item,
       case when c.convalidated then 'validated' else 'NOT VALID: legacy rows violate it (new writes still checked)' end as result
  from pg_constraint c where c.conrelid = 'public.records'::regclass and c.contype = 'c'
union all
select 'records', 'rows / distinct seq / min version',
       count(*) || ' / ' || count(distinct seq) || ' / ' || coalesce(min(version)::text, '-') from public.records
union all
select 'client privileges', 'authenticated can INSERT into records (must be false)',
       has_table_privilege('authenticated', 'public.records', 'INSERT')::text
union all
select 'backups', 'rows in record_backups', count(*)::text from public.record_backups
order by 1, 2;

-- ======== migrations/0008_typed_tables.sql ========
-- 0008: typed tables. Replaces the generic public.records (collection + data jsonb) with one real table per kind of data.
-- Read docs/SCHEMA.md first. Applied to production on 2026-12-03 (one transaction: all or nothing). 0009 then removed public.records.
-- On a fresh database it simply runs after 0001-0007 (nothing to copy).
--
-- Owner decisions (2026-12-03):
--   * links between items (habit_logs.habit_id, tasks.parent_id, routine_blocks.habit_id) are indexed, NOT enforced
--     (sync may deliver a log before its habit); parent/child data (workout_sets, course_lectures, ...) uses real foreign keys
--   * every table has an `extra` jsonb column: whatever a column cannot hold exactly (unknown fields, explicit nulls,
--     odd timestamp spellings) is kept there, so the app always gets back exactly what it stored
--   * deleted items are carried over; they live in public.deleted_items, so the typed tables hold live data only
--   * numbers are decimals (numeric), as the app allows
--   * body progress photos are gone (no column; an old photo would land in `extra`)
--   * public.records is frozen read-only at the end, and dropped by 0009 once the copy is confirmed
--
-- Sections: 1 types, sequence, registry   2 helpers   3 tables   4 JSON <-> row mapping   5 generic read/write
--           6 copy from public.records   7 verification (aborts everything on any difference)   8 cutover   9 report

-- ===================================================================================================================
-- 1. TYPES, SEQUENCE, REGISTRY
-- ===================================================================================================================
do $$ begin create domain public.ledger_id   as text check (char_length(value) between 1 and 200); exception when duplicate_object then null; end $$;
do $$ begin create domain public.ledger_date as date check (value between date '1970-01-01' and date '2200-12-31'); exception when duplicate_object then null; end $$;
do $$ begin create domain public.ledger_stat as text check (value in ('body','mind','skill','discipline')); exception when duplicate_object then null; end $$;
do $$ begin create domain public.ledger_unit as text check (value in ('kg','bw','sec')); exception when duplicate_object then null; end $$;
do $$ begin create domain public.ledger_extra as jsonb check (jsonb_typeof(value) = 'object'); exception when duplicate_object then null; end $$;

-- ONE sequence for all tables, so "everything after cursor N" is still one number. It continues after public.records,
-- so the cursors and versions every browser already holds stay valid.
create sequence if not exists public.sync_seq;
select setval('public.sync_seq', greatest(coalesce((select max(seq) from public.records), 0), (select last_value from public.records_seq), (select last_value from public.sync_seq), 1));
revoke all on sequence public.sync_seq from public, anon, authenticated;

-- Which table serves which app collection (read by the functions only).
create table if not exists public._sync_registry (
  collection text primary key,       -- the app's collection name (src/sync/types.ts COLLECTIONS)
  table_name text not null unique,
  key_col    text not null,          -- 'id', or 'key' for preferences
  to_json_fn text not null,          -- row -> the app's JSON (without `extra`)
  apply_fn   text not null           -- the app's JSON -> row (+ child rows)
);
alter table public._sync_registry enable row level security;
revoke all on public._sync_registry from public, anon, authenticated;

-- Rows the copy in section 6 could not map. Must stay empty (section 7 aborts otherwise).
create table if not exists public.migration_skipped (user_id uuid, collection text, id text, reason text, at timestamptz default now());
alter table public.migration_skipped enable row level security;
revoke all on public.migration_skipped from public, anon, authenticated;

-- ===================================================================================================================
-- 2. HELPERS
-- ===================================================================================================================
-- Strict JSON readers. A wrong JSON type raises LD001, which push_records reports as 'rejected' (never retried).
create or replace function public._jget(d jsonb, k text, want text, req boolean) returns jsonb
language plpgsql immutable set search_path = public, pg_temp as $$
declare t text := jsonb_typeof(d -> k);
begin
  if t is null or t = 'null' then
    if req then raise exception 'field %: required', k using errcode = 'LD001'; end if;
    return null;
  end if;
  if t <> want then raise exception 'field %: expected %', k, want using errcode = 'LD001'; end if;
  return d -> k;
end $$;
create or replace function public._jtext(d jsonb, k text, req boolean default true) returns text language sql immutable set search_path = public, pg_temp as
  $$ select public._jget(d, k, 'string', req) #>> '{}' $$;
create or replace function public._jnum(d jsonb, k text, req boolean default true) returns numeric language sql immutable set search_path = public, pg_temp as
  $$ select (public._jget(d, k, 'number', req) #>> '{}')::numeric $$;
create or replace function public._jbool(d jsonb, k text, req boolean default true) returns boolean language sql immutable set search_path = public, pg_temp as
  $$ select (public._jget(d, k, 'boolean', req) #>> '{}')::boolean $$;
create or replace function public._jarr(d jsonb, k text, req boolean default true) returns jsonb language sql immutable set search_path = public, pg_temp as
  $$ select public._jget(d, k, 'array', req) $$;
create or replace function public._jobj(d jsonb, k text, req boolean default true) returns jsonb language sql immutable set search_path = public, pg_temp as
  $$ select public._jget(d, k, 'object', req) $$;
-- YYYY-MM-DD, strict (the app's isISODate). 2026-02-30 raises 22008 -> rejected.
create or replace function public._jdate(d jsonb, k text, req boolean default true) returns date
language plpgsql immutable set search_path = public, pg_temp as $$
declare s text := public._jtext(d, k, req);
begin
  if s is null then return null; end if;
  if s !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'field %: expected YYYY-MM-DD', k using errcode = 'LD001'; end if;
  return s::date;
end $$;
-- a date column for a field the app keeps as free text (books.startedAt): not a date -> null (the text is kept in `extra`)
create or replace function public._jdate_loose(d jsonb, k text) returns date
language plpgsql immutable set search_path = public, pg_temp as $$
declare s text := public._jtext(d, k, false);
begin
  if s is null or s !~ '^\d{4}-\d{2}-\d{2}' then return null; end if;
  return left(s, 10)::date;
exception when others then return null;
end $$;
create or replace function public._jtime(d jsonb, k text, req boolean default true) returns time
language plpgsql immutable set search_path = public, pg_temp as $$
declare s text := public._jtext(d, k, req);
begin
  if s is null then return null; end if;
  if s !~ '^([01]\d|2[0-3]):[0-5]\d$' then raise exception 'field %: expected HH:MM', k using errcode = 'LD001'; end if;
  return s::time;
end $$;
-- timestamps: the app accepts anything Date.parse understands. Parsed when Postgres can, else null; the exact text is kept in `extra`.
create or replace function public._jts(d jsonb, k text, req boolean default true) returns timestamptz
language plpgsql stable set search_path = public, pg_temp set timezone = 'UTC' as $$
declare s text := public._jtext(d, k, req);
begin
  if s is null then return null; end if;
  return s::timestamptz;
exception when others then return null;
end $$;
create or replace function public._jid(d jsonb, p_id text) returns void
language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if jsonb_typeof(d) is distinct from 'object' then raise exception 'data must be a JSON object' using errcode = 'LD001'; end if;
  if d ->> 'id' is distinct from p_id then raise exception 'data.id does not match the item id' using errcode = 'LD001'; end if;
end $$;
create or replace function public._jtextarr(d jsonb, k text) returns text[]
language plpgsql immutable set search_path = public, pg_temp as $$
declare a jsonb := public._jarr(d, k); e jsonb; r text[] := '{}';
begin
  for e in select * from jsonb_array_elements(a) loop
    if jsonb_typeof(e) <> 'string' then raise exception 'field %: expected a list of strings', k using errcode = 'LD001'; end if;
    r := r || (e #>> '{}');
  end loop;
  return r;
end $$;
create or replace function public._jdays(d jsonb, k text) returns smallint[]
language plpgsql immutable set search_path = public, pg_temp as $$
declare a jsonb := public._jarr(d, k); e jsonb; r smallint[] := '{}';
begin
  for e in select * from jsonb_array_elements(a) loop
    if jsonb_typeof(e) <> 'number' or (e #>> '{}') !~ '^[0-6]$' then raise exception 'field %: expected weekdays 0..6', k using errcode = 'LD001'; end if;
    r := r || (e #>> '{}')::smallint;
  end loop;
  return r;
end $$;
-- output formats identical to what the app writes
create or replace function public._d(x date) returns text language sql immutable as $$ select to_char(x, 'YYYY-MM-DD') $$;
create or replace function public._t(x time) returns text language sql immutable as $$ select to_char(x, 'HH24:MI') $$;
create or replace function public._ts(x timestamptz) returns text language sql immutable set timezone = 'UTC' as
  $$ select to_char(x at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;
create or replace function public._tags_ok(t text[]) returns boolean language sql immutable as
  $$ select coalesce(cardinality(t) <= 50 and not exists (select 1 from unnest(t) x where x is null or char_length(x) > 100), false) $$;

-- `extra`: every top-level field whose value the columns did not reproduce exactly (unknown fields, explicit nulls, a timestamp
-- written differently, an unknown key inside a set...). Null when the columns hold everything.
create or replace function public._extra_for(d jsonb, rebuilt jsonb) returns jsonb
language plpgsql immutable set search_path = public, pg_temp as $$
declare k text; out jsonb;
begin
  select k2 into k from jsonb_object_keys(rebuilt) k2 where not d ? k2 limit 1;
  if k is not null then raise exception 'field %: cannot be stored exactly', k using errcode = 'LD001'; end if;
  select jsonb_object_agg(e.key, e.value) into out from jsonb_each(d) e where rebuilt -> e.key is distinct from e.value;
  return out;
end $$;

-- Trigger on every typed table: the server owns seq, version and updated_at (a client cannot choose them, nor can the SQL editor
-- by accident). A new row continues the version line of a deleted item or a purged one (deleted_items / record_tombstone_floor).
--   ledger.quiet = '1'     : the write of `extra` right after the row itself (same logical write: no new version)
--   ledger.migrating = '1' : section 6 copies version/seq/timestamps from public.records unchanged
create or replace function public._sync_before_write() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare k text;
begin
  if tg_op = 'UPDATE' and current_setting('ledger.quiet', true) = '1' then
    new.version := old.version; new.seq := old.seq; new.updated_at := old.updated_at; new.created_at := old.created_at;
    return new;
  end if;
  if current_setting('ledger.migrating', true) = '1' then
    new.seq := coalesce(new.seq, nextval('public.sync_seq'));
    new.created_at := coalesce(new.created_at, now()); new.updated_at := coalesce(new.updated_at, now());
    return new;
  end if;
  new.seq := nextval('public.sync_seq');
  new.updated_at := clock_timestamp();
  if tg_op = 'INSERT' then
    k := to_jsonb(new) ->> tg_argv[1];
    new.version := 1 + greatest(
      coalesce((select f.version from public.record_tombstone_floor f where f.user_id = new.user_id and f.collection = tg_argv[0] and f.id = k), 0),
      coalesce((select t.version from public.deleted_items t where t.user_id = new.user_id and t.collection = tg_argv[0] and t.id = k), 0));
    new.created_at := coalesce(new.created_at, now());
  else
    new.version := old.version + 1;
    new.created_at := old.created_at;
  end if;
  return new;
end $$;

-- ===================================================================================================================
-- 3. TABLES
-- Every item table: user_id -> auth.users (cascade), primary key (user_id, id), then its own columns, then `extra` and the
-- sync columns (version, seq, device_id, created_at, updated_at). Clients may only SELECT their own rows (RLS); every write
-- goes through push_records / restore_backup.
-- ===================================================================================================================

-- Deleted items (tombstones). Every device learns about a delete from here; purged after 90 days (purge_tombstones).
create table if not exists public.deleted_items (
  user_id    uuid not null references auth.users (id) on delete cascade,
  collection text not null,
  id         text not null,
  version    bigint not null check (version >= 1),
  seq        bigint not null,
  device_id  text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),   -- when it was deleted
  primary key (user_id, collection, id)
);
create or replace function public._tomb_before_write() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if current_setting('ledger.migrating', true) = '1' then
    new.seq := coalesce(new.seq, nextval('public.sync_seq')); return new;
  end if;
  new.seq := nextval('public.sync_seq');
  new.updated_at := clock_timestamp();
  if tg_op = 'UPDATE' then new.created_at := old.created_at; end if;
  return new;
end $$;
drop trigger if exists deleted_items_sync on public.deleted_items;
create trigger deleted_items_sync before insert or update on public.deleted_items for each row execute function public._tomb_before_write();
create unique index if not exists deleted_items_user_seq on public.deleted_items (user_id, seq);

create table if not exists public.habits (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  name text not null check (char_length(name) between 1 and 200),
  stat ledger_stat not null,
  xp numeric not null check (xp between 0 and 100000),
  minimum text check (char_length(minimum) <= 2000),
  archived boolean,
  cadence_type text not null check (cadence_type in ('daily','weekly','days')),
  cadence_per_week numeric check (cadence_per_week between 1 and 7),
  cadence_days smallint[] check (cardinality(cadence_days) <= 7),
  unit_label text check (char_length(unit_label) <= 100),
  unit_target numeric check (unit_target between 0 and 1000000),
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.habit_logs (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  habit_id ledger_id not null,                 -- -> habits.id (not enforced, see header)
  log_date ledger_date not null,
  level text not null check (level in ('full','min')),
  amount numeric check (amount between 0 and 10000000),
  note text check (char_length(note) <= 200000),
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists habit_logs_habit_date on public.habit_logs (user_id, habit_id, log_date);
create index if not exists habit_logs_date on public.habit_logs (user_id, log_date);

create table if not exists public.tasks (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  title text not null check (char_length(title) between 1 and 1000),
  done boolean not null,
  done_at timestamptz,
  task_date ledger_date,
  context text not null check (context in ('job','agency','personal','learning')),
  tags text[] not null default '{}' check (public._tags_ok(tags)),
  parent_id ledger_id,                         -- subtask -> tasks.id (not enforced)
  recurrence_every text check (recurrence_every in ('day','week','month')),
  recurrence_interval numeric check (recurrence_interval between 1 and 366),
  horizon text check (horizon in ('today','short','long')),
  effort smallint not null check (effort between 1 and 3),
  stat ledger_stat not null,
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists tasks_date on public.tasks (user_id, task_date);
create index if not exists tasks_parent on public.tasks (user_id, parent_id) where parent_id is not null;
create index if not exists tasks_tags on public.tasks using gin (tags);

create table if not exists public.routine_blocks (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  title text not null check (char_length(title) between 1 and 200),
  start_time time not null,
  end_time time not null,
  day_kind text not null check (day_kind in ('weekday','weekend','all')),
  kind text not null check (kind in ('fixed','agency','habit','focus','free')),
  fixed boolean,
  habit_id ledger_id,                          -- -> habits.id (not enforced)
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.workouts (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  workout_date ledger_date not null,
  name text not null check (char_length(name) <= 200),
  notes text check (char_length(notes) <= 200000),
  plan_id text check (char_length(plan_id) <= 200),
  has_queue boolean not null default false,    -- the app tells "no plan list" from an empty one
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists workouts_date on public.workouts (user_id, workout_date);
create table if not exists public.workout_sets (
  user_id    uuid not null,
  workout_id text not null,
  position   smallint not null check (position between 0 and 999),
  id         text not null check (char_length(id) between 1 and 200),
  exercise   text not null check (char_length(exercise) <= 200),
  reps       numeric not null check (reps between 0 and 100000),
  weight     numeric not null check (weight between 0 and 100000),
  unit       ledger_unit not null,
  note       text check (char_length(note) <= 2000),
  primary key (user_id, workout_id, position),
  foreign key (user_id, workout_id) references public.workouts (user_id, id) on delete cascade
);
create table if not exists public.workout_queue_items (
  user_id      uuid not null,
  workout_id   text not null,
  position     smallint not null check (position between 0 and 499),
  id           text not null check (char_length(id) between 1 and 200),
  name         text not null check (char_length(name) <= 200),
  sets         numeric not null check (sets between 0 and 1000),
  reps         numeric not null check (reps between 0 and 100000),
  unit         ledger_unit not null,
  demo         text check (char_length(demo) <= 2000),
  instructions text check (char_length(instructions) <= 200000),   -- the app's `text`
  note         text check (char_length(note) <= 200000),
  skipped      boolean,
  total        numeric check (total between 1 and 1000000),        -- Plan B: reps to reach in any number of sets
  minutes      numeric check (minutes between 1 and 1000),         -- Plan B: time cap
  primary key (user_id, workout_id, position),
  foreign key (user_id, workout_id) references public.workouts (user_id, id) on delete cascade
);

create table if not exists public.body_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  entry_date ledger_date not null,
  weight_kg numeric check (weight_kg between 1 and 1000),
  measurements_set boolean not null default false,   -- the app tells "no measurements" from an empty map
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists body_log_date on public.body_log (user_id, entry_date);
create table if not exists public.body_measurements (
  user_id  uuid not null,
  entry_id text not null,
  name     text not null check (char_length(name) <= 200),
  value    numeric not null check (value between 0 and 10000),
  primary key (user_id, entry_id, name),
  foreign key (user_id, entry_id) references public.body_log (user_id, id) on delete cascade
);

create table if not exists public.journal_entries (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  entry_date ledger_date not null,
  body text not null check (char_length(body) <= 200000),
  kind text not null check (kind in ('daily','weekly')),
  mood smallint check (mood between 1 and 5),
  energy smallint check (energy between 1 and 5),
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists journal_entries_date on public.journal_entries (user_id, entry_date);

create table if not exists public.rewards (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  title text not null check (char_length(title) between 1 and 300),
  cost numeric not null check (cost between 0 and 10000000),     -- total XP needed
  claimed_at timestamptz,
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.xp_events (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  event_date ledger_date not null,
  stat ledger_stat not null,
  amount numeric not null check (amount between -100000 and 100000),
  reason text not null check (char_length(reason) <= 500),
  ref text check (char_length(ref) <= 200),    -- what earned it, e.g. habit:read:2026-12-01, wake:2026-12-01, miss:gym:wk:2026-11-30
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists xp_events_date on public.xp_events (user_id, event_date);
create index if not exists xp_events_ref on public.xp_events (user_id, ref) where ref is not null;

create table if not exists public.books (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  title text not null check (char_length(title) between 1 and 500),
  author text check (char_length(author) <= 300),
  status text not null check (status in ('reading','done','queued')),
  kind text check (kind in ('self','story')),
  pages numeric check (pages between 0 and 100000),
  page numeric check (page between 0 and 100000),
  started_on date,
  finished_on date,
  rating numeric check (rating between 0 and 5),
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.conversations (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  convo_date ledger_date not null,
  who text not null check (char_length(who) <= 300),
  note text check (char_length(note) <= 200000),
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.rejections (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  rejection_date ledger_date not null,
  logged_at timestamptz,                       -- the app's createdAt
  what text not null check (char_length(what) <= 200000),
  who text check (char_length(who) <= 500),
  note text check (char_length(note) <= 200000),
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists rejections_date on public.rejections (user_id, rejection_date);

create table if not exists public.saved_videos (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  yt_id text not null check (char_length(yt_id) between 1 and 64),
  title text not null check (char_length(title) <= 500),
  tag text not null check (tag in ('learn','fun')),
  added_at timestamptz,
  watched_at timestamptz,
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- topic / sub are plain text: the app adds topics (Mentalism...) without a database change
create table if not exists public.channels (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  handle text not null check (char_length(handle) between 1 and 200),
  cid text check (char_length(cid) <= 100),
  topic text not null check (char_length(topic) between 1 and 40),
  sub text check (char_length(sub) <= 40),
  name text check (char_length(name) <= 200),
  about text check (char_length(about) <= 500),
  list_name text check (list_name in ('mine','suggested','hidden')),
  origin text check (origin in ('pick','suggest','custom')),
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.courses (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  kind text not null check (kind in ('playlist','link')),
  title text not null check (char_length(title) between 1 and 300),
  author text check (char_length(author) <= 200),                  -- the app's `by`
  topic text not null check (char_length(topic) between 1 and 40),
  sub text check (char_length(sub) <= 40),
  list_name text not null check (list_name in ('mine','suggested','hidden')),
  origin text not null check (origin in ('pick','suggest','custom')),
  url text check (char_length(url) <= 500),
  lecture_count numeric check (lecture_count between 0 and 100000),
  about text check (char_length(about) <= 500),
  lectures_set boolean not null default false,  -- the app tells "never fetched" from an empty list
  lectures_fetched_at timestamptz,              -- the app's videosAt (ms epoch)
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create table if not exists public.course_lectures (
  user_id    uuid not null,
  course_id  text not null,
  position   smallint not null check (position between 0 and 499),
  yt_id      text not null check (char_length(yt_id) between 1 and 64),
  title      text not null check (char_length(title) <= 300),
  duration_s numeric not null check (duration_s between 0 and 10000000),
  primary key (user_id, course_id, position),
  foreign key (user_id, course_id) references public.courses (user_id, id) on delete cascade
);

create table if not exists public.one_logs (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,
  log_date ledger_date not null,
  exercise text not null check (char_length(exercise) between 1 and 40),
  sets numeric not null check (sets between 0 and 1000),
  reps numeric not null check (reps between 0 and 100000),
  effort numeric check (effort between 0 and 10),
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists one_logs_date on public.one_logs (user_id, log_date);

create table if not exists public.wake_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,                             -- 'wake:<date>', the app's sync id
  wake_date ledger_date not null,
  wake_time time not null,
  constraint wake_log_id_matches check (id = 'wake:' || to_char(wake_date, 'YYYY-MM-DD')),
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.settings (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null default 'settings' check (id = 'settings'),   -- one row per user
  theme text not null check (theme in ('dark','light')),
  skin text check (char_length(skin) <= 64),
  wake_time time not null,
  weekend_wake time,
  display_name text not null check (char_length(display_name) <= 200),
  settled_through ledger_date,                  -- missed-day penalties are applied up to this date
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- small synced values (gym plan, mobility ticks, feed preferences...). The values are the app's own strings (often JSON).
create table if not exists public.preferences (
  user_id uuid not null references auth.users (id) on delete cascade,
  key ledger_id not null,
  value text not null check (char_length(value) <= 200000),
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- ===================================================================================================================
-- 4. JSON <-> ROW MAPPING. _to_json_<table>(row) rebuilds the app's object from the columns (absent = SQL NULL, omitted);
-- _apply_<table>(...) checks types and upserts the row and its child rows. `extra` is handled generically in section 5.
-- ===================================================================================================================

create or replace function public._to_json_habits(r public.habits) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'name', r.name, 'stat', r.stat, 'xp', r.xp, 'minimum', r.minimum, 'archived', r.archived,
    'cadence', case r.cadence_type when 'daily'  then jsonb_build_object('type', 'daily')
                                   when 'weekly' then jsonb_build_object('type', 'weekly', 'perWeek', r.cadence_per_week)
                                   else jsonb_build_object('type', 'days', 'days', to_jsonb(r.cadence_days)) end,
    'unit', case when r.unit_label is null and r.unit_target is null then null else jsonb_build_object('label', r.unit_label, 'target', r.unit_target) end)) $$;
create or replace function public._apply_habits(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare cad jsonb := public._jobj(d, 'cadence'); un jsonb := public._jobj(d, 'unit', false); ct text := public._jtext(cad, 'type');
        pw numeric; dy smallint[]; ul text; ut numeric;
begin
  perform public._jid(d, p_id);
  if ct = 'weekly' then pw := public._jnum(cad, 'perWeek');
  elsif ct = 'days' then dy := public._jdays(cad, 'days');
  elsif ct <> 'daily' then raise exception 'cadence.type must be daily, weekly or days' using errcode = 'LD001'; end if;
  if un is not null then ul := public._jtext(un, 'label'); ut := public._jnum(un, 'target'); end if;
  insert into public.habits as t (user_id, id, name, stat, xp, minimum, archived, cadence_type, cadence_per_week, cadence_days, unit_label, unit_target, extra, device_id)
  values (p_uid, p_id, public._jtext(d, 'name'), public._jtext(d, 'stat'), public._jnum(d, 'xp'), public._jtext(d, 'minimum', false), public._jbool(d, 'archived', false),
          ct, pw, dy, ul, ut, null, p_dev)
  on conflict (user_id, id) do update set name = excluded.name, stat = excluded.stat, xp = excluded.xp, minimum = excluded.minimum, archived = excluded.archived,
    cadence_type = excluded.cadence_type, cadence_per_week = excluded.cadence_per_week, cadence_days = excluded.cadence_days,
    unit_label = excluded.unit_label, unit_target = excluded.unit_target, extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_habit_logs(r public.habit_logs) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'habitId', r.habit_id, 'date', public._d(r.log_date), 'level', r.level, 'amount', r.amount, 'note', r.note)) $$;
create or replace function public._apply_habit_logs(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  insert into public.habit_logs as t (user_id, id, habit_id, log_date, level, amount, note, extra, device_id)
  values (p_uid, p_id, public._jtext(d, 'habitId'), public._jdate(d, 'date'), public._jtext(d, 'level'), public._jnum(d, 'amount', false), public._jtext(d, 'note', false), null, p_dev)
  on conflict (user_id, id) do update set habit_id = excluded.habit_id, log_date = excluded.log_date, level = excluded.level, amount = excluded.amount,
    note = excluded.note, extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_tasks(r public.tasks) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'title', r.title, 'done', r.done, 'doneAt', public._ts(r.done_at), 'date', public._d(r.task_date), 'context', r.context,
    'tags', to_jsonb(r.tags), 'parentId', r.parent_id, 'horizon', r.horizon, 'effort', r.effort, 'stat', r.stat,
    'recurrence', case when r.recurrence_every is null then null else jsonb_build_object('every', r.recurrence_every, 'interval', r.recurrence_interval) end)) $$;
create or replace function public._apply_tasks(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare rc jsonb := public._jobj(d, 'recurrence', false); re text; ri numeric; ef numeric := public._jnum(d, 'effort');
begin
  perform public._jid(d, p_id);
  if rc is not null then re := public._jtext(rc, 'every'); ri := public._jnum(rc, 'interval'); end if;
  if ef not in (1, 2, 3) then raise exception 'field effort: expected 1, 2 or 3' using errcode = 'LD001'; end if;
  insert into public.tasks as t (user_id, id, title, done, done_at, task_date, context, tags, parent_id, recurrence_every, recurrence_interval, horizon, effort, stat, extra, device_id)
  values (p_uid, p_id, public._jtext(d, 'title'), public._jbool(d, 'done'), public._jts(d, 'doneAt', false), public._jdate(d, 'date', false), public._jtext(d, 'context'),
          public._jtextarr(d, 'tags'), public._jtext(d, 'parentId', false), re, ri, public._jtext(d, 'horizon', false), ef::smallint, public._jtext(d, 'stat'), null, p_dev)
  on conflict (user_id, id) do update set title = excluded.title, done = excluded.done, done_at = excluded.done_at, task_date = excluded.task_date,
    context = excluded.context, tags = excluded.tags, parent_id = excluded.parent_id, recurrence_every = excluded.recurrence_every,
    recurrence_interval = excluded.recurrence_interval, horizon = excluded.horizon, effort = excluded.effort, stat = excluded.stat,
    extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_routine_blocks(r public.routine_blocks) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'title', r.title, 'start', public._t(r.start_time), 'end', public._t(r.end_time),
    'day', r.day_kind, 'kind', r.kind, 'fixed', r.fixed, 'habitId', r.habit_id)) $$;
create or replace function public._apply_routine_blocks(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  insert into public.routine_blocks as t (user_id, id, title, start_time, end_time, day_kind, kind, fixed, habit_id, extra, device_id)
  values (p_uid, p_id, public._jtext(d, 'title'), public._jtime(d, 'start'), public._jtime(d, 'end'), public._jtext(d, 'day'), public._jtext(d, 'kind'),
          public._jbool(d, 'fixed', false), public._jtext(d, 'habitId', false), null, p_dev)
  on conflict (user_id, id) do update set title = excluded.title, start_time = excluded.start_time, end_time = excluded.end_time, day_kind = excluded.day_kind,
    kind = excluded.kind, fixed = excluded.fixed, habit_id = excluded.habit_id, extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_workouts(r public.workouts) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'date', public._d(r.workout_date), 'name', r.name, 'notes', r.notes, 'planId', r.plan_id,
    'sets', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', s.id, 'exercise', s.exercise, 'reps', s.reps, 'weight', s.weight, 'unit', s.unit, 'note', s.note))
                             order by s.position)
                        from public.workout_sets s where s.user_id = r.user_id and s.workout_id = r.id), '[]'::jsonb),
    'queue', case when r.has_queue then coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', q.id, 'name', q.name, 'sets', q.sets, 'reps', q.reps, 'unit', q.unit,
                             'demo', q.demo, 'text', q.instructions, 'note', q.note, 'skipped', q.skipped, 'total', q.total, 'minutes', q.minutes)) order by q.position)
                        from public.workout_queue_items q where q.user_id = r.user_id and q.workout_id = r.id), '[]'::jsonb) end)) $$;
create or replace function public._apply_workouts(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare sets jsonb := public._jarr(d, 'sets'); q jsonb := public._jarr(d, 'queue', false); e jsonb; i int;
begin
  perform public._jid(d, p_id);
  insert into public.workouts as t (user_id, id, workout_date, name, notes, plan_id, has_queue, extra, device_id)
  values (p_uid, p_id, public._jdate(d, 'date'), public._jtext(d, 'name'), public._jtext(d, 'notes', false), public._jtext(d, 'planId', false), q is not null, null, p_dev)
  on conflict (user_id, id) do update set workout_date = excluded.workout_date, name = excluded.name, notes = excluded.notes, plan_id = excluded.plan_id,
    has_queue = excluded.has_queue, extra = null, device_id = coalesce(excluded.device_id, t.device_id);
  delete from public.workout_sets where user_id = p_uid and workout_id = p_id;
  delete from public.workout_queue_items where user_id = p_uid and workout_id = p_id;
  i := 0;
  for e in select * from jsonb_array_elements(sets) loop
    if jsonb_typeof(e) <> 'object' then raise exception 'field sets: expected objects' using errcode = 'LD001'; end if;
    insert into public.workout_sets (user_id, workout_id, position, id, exercise, reps, weight, unit, note)
    values (p_uid, p_id, i, public._jtext(e, 'id'), public._jtext(e, 'exercise'), public._jnum(e, 'reps'), public._jnum(e, 'weight'), public._jtext(e, 'unit'), public._jtext(e, 'note', false));
    i := i + 1;
  end loop;
  if q is not null then
    i := 0;
    for e in select * from jsonb_array_elements(q) loop
      if jsonb_typeof(e) <> 'object' then raise exception 'field queue: expected objects' using errcode = 'LD001'; end if;
      insert into public.workout_queue_items (user_id, workout_id, position, id, name, sets, reps, unit, demo, instructions, note, skipped, total, minutes)
      values (p_uid, p_id, i, public._jtext(e, 'id'), public._jtext(e, 'name'), public._jnum(e, 'sets'), public._jnum(e, 'reps'), public._jtext(e, 'unit'),
              public._jtext(e, 'demo', false), public._jtext(e, 'text', false), public._jtext(e, 'note', false), public._jbool(e, 'skipped', false),
              public._jnum(e, 'total', false), public._jnum(e, 'minutes', false));
      i := i + 1;
    end loop;
  end if;
end $$;

create or replace function public._to_json_body_log(r public.body_log) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'date', public._d(r.entry_date), 'weightKg', r.weight_kg,
    'measurements', case when r.measurements_set then coalesce((select jsonb_object_agg(m.name, m.value) from public.body_measurements m
                                                                  where m.user_id = r.user_id and m.entry_id = r.id), '{}'::jsonb) end)) $$;
create or replace function public._apply_body_log(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m jsonb := public._jobj(d, 'measurements', false); k text;
begin
  perform public._jid(d, p_id);
  insert into public.body_log as t (user_id, id, entry_date, weight_kg, measurements_set, extra, device_id)
  values (p_uid, p_id, public._jdate(d, 'date'), public._jnum(d, 'weightKg', false), m is not null, null, p_dev)
  on conflict (user_id, id) do update set entry_date = excluded.entry_date, weight_kg = excluded.weight_kg, measurements_set = excluded.measurements_set,
    extra = null, device_id = coalesce(excluded.device_id, t.device_id);
  delete from public.body_measurements where user_id = p_uid and entry_id = p_id;
  if m is not null then
    for k in select jsonb_object_keys(m) loop
      insert into public.body_measurements (user_id, entry_id, name, value) values (p_uid, p_id, k, public._jnum(m, k));
    end loop;
  end if;
end $$;

create or replace function public._to_json_journal_entries(r public.journal_entries) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'date', public._d(r.entry_date), 'body', r.body, 'kind', r.kind, 'mood', r.mood, 'energy', r.energy)) $$;
create or replace function public._apply_journal_entries(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare mo numeric := public._jnum(d, 'mood', false); en numeric := public._jnum(d, 'energy', false);
begin
  perform public._jid(d, p_id);
  if mo is not null and mo not in (1, 2, 3, 4, 5) or en is not null and en not in (1, 2, 3, 4, 5) then raise exception 'mood/energy: expected 1..5' using errcode = 'LD001'; end if;
  insert into public.journal_entries as t (user_id, id, entry_date, body, kind, mood, energy, extra, device_id)
  values (p_uid, p_id, public._jdate(d, 'date'), public._jtext(d, 'body'), public._jtext(d, 'kind'), mo::smallint, en::smallint, null, p_dev)
  on conflict (user_id, id) do update set entry_date = excluded.entry_date, body = excluded.body, kind = excluded.kind, mood = excluded.mood, energy = excluded.energy,
    extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_rewards(r public.rewards) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'title', r.title, 'cost', r.cost, 'claimedAt', public._ts(r.claimed_at))) $$;
create or replace function public._apply_rewards(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  insert into public.rewards as t (user_id, id, title, cost, claimed_at, extra, device_id)
  values (p_uid, p_id, public._jtext(d, 'title'), public._jnum(d, 'cost'), public._jts(d, 'claimedAt', false), null, p_dev)
  on conflict (user_id, id) do update set title = excluded.title, cost = excluded.cost, claimed_at = excluded.claimed_at, extra = null,
    device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_xp_events(r public.xp_events) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'date', public._d(r.event_date), 'stat', r.stat, 'amount', r.amount, 'reason', r.reason, 'ref', r.ref)) $$;
create or replace function public._apply_xp_events(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  insert into public.xp_events as t (user_id, id, event_date, stat, amount, reason, ref, extra, device_id)
  values (p_uid, p_id, public._jdate(d, 'date'), public._jtext(d, 'stat'), public._jnum(d, 'amount'), public._jtext(d, 'reason'), public._jtext(d, 'ref', false), null, p_dev)
  on conflict (user_id, id) do update set event_date = excluded.event_date, stat = excluded.stat, amount = excluded.amount, reason = excluded.reason, ref = excluded.ref,
    extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_books(r public.books) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'title', r.title, 'author', r.author, 'status', r.status, 'kind', r.kind, 'pages', r.pages, 'page', r.page,
    'startedAt', public._d(r.started_on), 'finishedAt', public._d(r.finished_on), 'rating', r.rating)) $$;
create or replace function public._apply_books(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  perform public._jtext(d, 'startedAt', false), public._jtext(d, 'finishedAt', false);   -- type check (free text in the app)
  insert into public.books as t (user_id, id, title, author, status, kind, pages, page, started_on, finished_on, rating, extra, device_id)
  values (p_uid, p_id, public._jtext(d, 'title'), public._jtext(d, 'author', false), public._jtext(d, 'status'), public._jtext(d, 'kind', false), public._jnum(d, 'pages', false),
          public._jnum(d, 'page', false), public._jdate_loose(d, 'startedAt'), public._jdate_loose(d, 'finishedAt'), public._jnum(d, 'rating', false), null, p_dev)
  on conflict (user_id, id) do update set title = excluded.title, author = excluded.author, status = excluded.status, kind = excluded.kind, pages = excluded.pages,
    page = excluded.page, started_on = excluded.started_on, finished_on = excluded.finished_on, rating = excluded.rating, extra = null,
    device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_conversations(r public.conversations) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'date', public._d(r.convo_date), 'who', r.who, 'note', r.note)) $$;
create or replace function public._apply_conversations(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  insert into public.conversations as t (user_id, id, convo_date, who, note, extra, device_id)
  values (p_uid, p_id, public._jdate(d, 'date'), public._jtext(d, 'who'), public._jtext(d, 'note', false), null, p_dev)
  on conflict (user_id, id) do update set convo_date = excluded.convo_date, who = excluded.who, note = excluded.note, extra = null,
    device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_rejections(r public.rejections) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'date', public._d(r.rejection_date), 'createdAt', public._ts(r.logged_at), 'what', r.what, 'who', r.who, 'note', r.note)) $$;
create or replace function public._apply_rejections(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  perform public._jtext(d, 'createdAt');
  insert into public.rejections as t (user_id, id, rejection_date, logged_at, what, who, note, extra, device_id)
  values (p_uid, p_id, public._jdate(d, 'date'), public._jts(d, 'createdAt'), public._jtext(d, 'what'), public._jtext(d, 'who', false), public._jtext(d, 'note', false), null, p_dev)
  on conflict (user_id, id) do update set rejection_date = excluded.rejection_date, logged_at = excluded.logged_at, what = excluded.what, who = excluded.who,
    note = excluded.note, extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_saved_videos(r public.saved_videos) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'ytId', r.yt_id, 'title', r.title, 'tag', r.tag, 'addedAt', public._ts(r.added_at), 'watchedAt', public._ts(r.watched_at))) $$;
create or replace function public._apply_saved_videos(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  perform public._jtext(d, 'addedAt');
  insert into public.saved_videos as t (user_id, id, yt_id, title, tag, added_at, watched_at, extra, device_id)
  values (p_uid, p_id, public._jtext(d, 'ytId'), public._jtext(d, 'title'), public._jtext(d, 'tag'), public._jts(d, 'addedAt'), public._jts(d, 'watchedAt', false), null, p_dev)
  on conflict (user_id, id) do update set yt_id = excluded.yt_id, title = excluded.title, tag = excluded.tag, added_at = excluded.added_at, watched_at = excluded.watched_at,
    extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_channels(r public.channels) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'handle', r.handle, 'cid', r.cid, 'topic', r.topic, 'sub', r.sub, 'name', r.name, 'about', r.about,
    'list', r.list_name, 'origin', r.origin)) $$;
create or replace function public._apply_channels(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  insert into public.channels as t (user_id, id, handle, cid, topic, sub, name, about, list_name, origin, extra, device_id)
  values (p_uid, p_id, public._jtext(d, 'handle'), public._jtext(d, 'cid', false), public._jtext(d, 'topic'), public._jtext(d, 'sub', false), public._jtext(d, 'name', false),
          public._jtext(d, 'about', false), public._jtext(d, 'list', false), public._jtext(d, 'origin', false), null, p_dev)
  on conflict (user_id, id) do update set handle = excluded.handle, cid = excluded.cid, topic = excluded.topic, sub = excluded.sub, name = excluded.name, about = excluded.about,
    list_name = excluded.list_name, origin = excluded.origin, extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_courses(r public.courses) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'kind', r.kind, 'title', r.title, 'by', r.author, 'topic', r.topic, 'sub', r.sub, 'list', r.list_name,
    'origin', r.origin, 'url', r.url, 'count', r.lecture_count, 'about', r.about,
    'videosAt', (extract(epoch from r.lectures_fetched_at) * 1000)::numeric,
    'videos', case when r.lectures_set then coalesce((select jsonb_agg(jsonb_build_array(l.yt_id, l.title, l.duration_s) order by l.position)
                       from public.course_lectures l where l.user_id = r.user_id and l.course_id = r.id), '[]'::jsonb) end)) $$;
create or replace function public._apply_courses(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v jsonb := public._jarr(d, 'videos', false); e jsonb; i int := 0; ms numeric := public._jnum(d, 'videosAt', false);
begin
  perform public._jid(d, p_id);
  insert into public.courses as t (user_id, id, kind, title, author, topic, sub, list_name, origin, url, lecture_count, about, lectures_set, lectures_fetched_at, extra, device_id)
  values (p_uid, p_id, public._jtext(d, 'kind'), public._jtext(d, 'title'), public._jtext(d, 'by', false), public._jtext(d, 'topic'), public._jtext(d, 'sub', false),
          public._jtext(d, 'list'), public._jtext(d, 'origin'), public._jtext(d, 'url', false), public._jnum(d, 'count', false), public._jtext(d, 'about', false),
          v is not null, case when ms is null then null else timestamptz 'epoch' + ms * interval '1 millisecond' end, null, p_dev)
  on conflict (user_id, id) do update set kind = excluded.kind, title = excluded.title, author = excluded.author, topic = excluded.topic, sub = excluded.sub,
    list_name = excluded.list_name, origin = excluded.origin, url = excluded.url, lecture_count = excluded.lecture_count, about = excluded.about,
    lectures_set = excluded.lectures_set, lectures_fetched_at = excluded.lectures_fetched_at, extra = null, device_id = coalesce(excluded.device_id, t.device_id);
  delete from public.course_lectures where user_id = p_uid and course_id = p_id;
  if v is not null then
    for e in select * from jsonb_array_elements(v) loop
      if jsonb_typeof(e) <> 'array' or jsonb_array_length(e) <> 3 or jsonb_typeof(e -> 0) <> 'string' or jsonb_typeof(e -> 1) <> 'string' or jsonb_typeof(e -> 2) <> 'number' then
        raise exception 'videos must be [ytId, title, seconds] triples' using errcode = 'LD001';
      end if;
      insert into public.course_lectures (user_id, course_id, position, yt_id, title, duration_s) values (p_uid, p_id, i, e ->> 0, e ->> 1, (e ->> 2)::numeric);
      i := i + 1;
    end loop;
  end if;
end $$;

create or replace function public._to_json_one_logs(r public.one_logs) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'date', public._d(r.log_date), 'exercise', r.exercise, 'sets', r.sets, 'reps', r.reps, 'effort', r.effort)) $$;
create or replace function public._apply_one_logs(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  insert into public.one_logs as t (user_id, id, log_date, exercise, sets, reps, effort, extra, device_id)
  values (p_uid, p_id, public._jdate(d, 'date'), public._jtext(d, 'exercise'), public._jnum(d, 'sets'), public._jnum(d, 'reps'), public._jnum(d, 'effort', false), null, p_dev)
  on conflict (user_id, id) do update set log_date = excluded.log_date, exercise = excluded.exercise, sets = excluded.sets, reps = excluded.reps, effort = excluded.effort,
    extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_wake_log(r public.wake_log) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('date', public._d(r.wake_date), 'time', public._t(r.wake_time)) $$;
create or replace function public._apply_wake_log(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare wd date;
begin
  if jsonb_typeof(d) is distinct from 'object' then raise exception 'data must be a JSON object' using errcode = 'LD001'; end if;
  wd := public._jdate(d, 'date');
  if p_id is distinct from 'wake:' || public._d(wd) then raise exception 'wake item id must be wake:<date>' using errcode = 'LD001'; end if;
  insert into public.wake_log as t (user_id, id, wake_date, wake_time, extra, device_id)
  values (p_uid, p_id, wd, public._jtime(d, 'time'), null, p_dev)
  on conflict (user_id, id) do update set wake_date = excluded.wake_date, wake_time = excluded.wake_time, extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_settings(r public.settings) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'theme', r.theme, 'skin', r.skin, 'wakeTime', public._t(r.wake_time), 'weekendWake', public._t(r.weekend_wake),
    'name', r.display_name, 'settledThrough', public._d(r.settled_through))) $$;
create or replace function public._apply_settings(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  if p_id <> 'settings' then raise exception 'the settings item id must be settings' using errcode = 'LD001'; end if;
  insert into public.settings as t (user_id, id, theme, skin, wake_time, weekend_wake, display_name, settled_through, extra, device_id)
  values (p_uid, p_id, public._jtext(d, 'theme'), public._jtext(d, 'skin', false), public._jtime(d, 'wakeTime'), public._jtime(d, 'weekendWake', false), public._jtext(d, 'name'),
          public._jdate(d, 'settledThrough', false), null, p_dev)
  on conflict (user_id, id) do update set theme = excluded.theme, skin = excluded.skin, wake_time = excluded.wake_time, weekend_wake = excluded.weekend_wake,
    display_name = excluded.display_name, settled_through = excluded.settled_through, extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

create or replace function public._to_json_preferences(r public.preferences) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('id', r.key, 'value', r.value) $$;
create or replace function public._apply_preferences(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  insert into public.preferences as t (user_id, key, value, extra, device_id)
  values (p_uid, p_id, public._jtext(d, 'value'), null, p_dev)
  on conflict (user_id, key) do update set value = excluded.value, extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

insert into public._sync_registry (collection, table_name, key_col, to_json_fn, apply_fn) values
  ('habits',        'habits',          'id',  '_to_json_habits',          '_apply_habits'),
  ('habitLogs',     'habit_logs',      'id',  '_to_json_habit_logs',      '_apply_habit_logs'),
  ('tasks',         'tasks',           'id',  '_to_json_tasks',           '_apply_tasks'),
  ('blocks',        'routine_blocks',  'id',  '_to_json_routine_blocks',  '_apply_routine_blocks'),
  ('workouts',      'workouts',        'id',  '_to_json_workouts',        '_apply_workouts'),
  ('body',          'body_log',        'id',  '_to_json_body_log',        '_apply_body_log'),
  ('journal',       'journal_entries', 'id',  '_to_json_journal_entries', '_apply_journal_entries'),
  ('rewards',       'rewards',         'id',  '_to_json_rewards',         '_apply_rewards'),
  ('xp',            'xp_events',       'id',  '_to_json_xp_events',       '_apply_xp_events'),
  ('books',         'books',           'id',  '_to_json_books',           '_apply_books'),
  ('conversations', 'conversations',   'id',  '_to_json_conversations',   '_apply_conversations'),
  ('rejections',    'rejections',      'id',  '_to_json_rejections',      '_apply_rejections'),
  ('videos',        'saved_videos',    'id',  '_to_json_saved_videos',    '_apply_saved_videos'),
  ('channels',      'channels',        'id',  '_to_json_channels',        '_apply_channels'),
  ('courses',       'courses',         'id',  '_to_json_courses',         '_apply_courses'),
  ('oneLogs',       'one_logs',        'id',  '_to_json_one_logs',        '_apply_one_logs'),
  ('wake',          'wake_log',        'id',  '_to_json_wake_log',        '_apply_wake_log'),
  ('meta',          'settings',        'id',  '_to_json_settings',        '_apply_settings'),
  ('kv',            'preferences',     'key', '_to_json_preferences',     '_apply_preferences')
on conflict (collection) do update set table_name = excluded.table_name, key_col = excluded.key_col, to_json_fn = excluded.to_json_fn, apply_fn = excluded.apply_fn;

-- Same rules for every item table: sync trigger, pull index, version check, RLS select-own, SELECT only for clients, realtime.
do $$
declare r public._sync_registry; t text;
begin
  for r in select * from public._sync_registry loop
    execute format('create unique index if not exists %I on public.%I (user_id, seq)', r.table_name || '_user_seq', r.table_name);
    execute format('drop trigger if exists %I on public.%I', r.table_name || '_sync', r.table_name);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public._sync_before_write(%L, %L)',
                   r.table_name || '_sync', r.table_name, r.collection, r.key_col);
    execute format('alter table public.%I drop constraint if exists %I', r.table_name, r.table_name || '_version_pos');
    execute format('alter table public.%I add constraint %I check (version >= 1)', r.table_name, r.table_name || '_version_pos');
  end loop;
  foreach t in array array['deleted_items','habits','habit_logs','tasks','routine_blocks','workouts','workout_sets','workout_queue_items','body_log','body_measurements',
                           'journal_entries','rewards','xp_events','books','conversations','rejections','saved_videos','channels','courses','course_lectures',
                           'one_logs','wake_log','settings','preferences'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || ' select own', t);
    execute format('create policy %I on public.%I for select to authenticated using (auth.uid() = user_id)', t || ' select own', t);
  end loop;
  -- realtime: item tables + deleted_items (child rows always change together with their parent)
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    for t in select table_name from public._sync_registry union all select 'deleted_items' loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ===================================================================================================================
-- 5. GENERIC READ / WRITE (used by push_records, restore_backup and the copy)
-- ===================================================================================================================

-- Write one item (no version check: the caller does that). Live: upsert the row (+children), store what the columns
-- cannot hold in `extra`, drop a tombstone. Deleted: remove the row (children cascade) and record a tombstone.
create or replace function public._write_item(p_uid uuid, p_coll text, p_id text, p_data jsonb, p_deleted boolean, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare reg public._sync_registry; v bigint; rebuilt jsonb;
begin
  select * into reg from public._sync_registry where collection = p_coll;
  if not found then raise exception 'unknown collection' using errcode = 'LD001'; end if;
  if p_deleted then
    execute format('delete from public.%I where user_id = $1 and %I = $2 returning version', reg.table_name, reg.key_col) into v using p_uid, p_id;
    if v is not null then
      insert into public.deleted_items as t (user_id, collection, id, version, device_id) values (p_uid, p_coll, p_id, v + 1, p_dev)
      on conflict (user_id, collection, id) do update set version = excluded.version, device_id = coalesce(excluded.device_id, t.device_id);
    else
      update public.deleted_items set version = version + 1, device_id = coalesce(p_dev, device_id)
       where user_id = p_uid and collection = p_coll and id = p_id;
      if not found then
        insert into public.deleted_items (user_id, collection, id, version, device_id)
        values (p_uid, p_coll, p_id, 1 + coalesce((select f.version from public.record_tombstone_floor f where f.user_id = p_uid and f.collection = p_coll and f.id = p_id), 0), p_dev);
      end if;
    end if;
    return;
  end if;
  execute format('select public.%I($1, $2, $3, $4)', reg.apply_fn) using p_uid, p_id, p_data, p_dev;
  execute format('select public.%I(t) from public.%I t where t.user_id = $1 and t.%I = $2', reg.to_json_fn, reg.table_name, reg.key_col) into rebuilt using p_uid, p_id;
  rebuilt := public._extra_for(p_data, rebuilt);
  if rebuilt is not null then
    perform set_config('ledger.quiet', '1', true);
    execute format('update public.%I set extra = $3 where user_id = $1 and %I = $2', reg.table_name, reg.key_col) using p_uid, p_id, rebuilt;
    perform set_config('ledger.quiet', '0', true);
  end if;
  delete from public.deleted_items where user_id = p_uid and collection = p_coll and id = p_id;
end $$;

-- The current state of one item as the app's RemoteRow ({collection,id,data,deleted,version,seq,updated_at,device_id}); null when unknown.
create or replace function public._envelope(p_uid uuid, p_coll text, p_id text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare reg public._sync_registry; j jsonb;
begin
  select * into reg from public._sync_registry where collection = p_coll;
  if found then
    execute format($f$select jsonb_build_object('collection', %L::text, 'id', t.%I, 'data', public.%I(t) || coalesce(t.extra, '{}'::jsonb),
                            'deleted', false, 'version', t.version, 'seq', t.seq, 'updated_at', t.updated_at, 'device_id', t.device_id)
                     from public.%I t where t.user_id = $1 and t.%I = $2$f$, p_coll, reg.key_col, reg.to_json_fn, reg.table_name, reg.key_col) into j using p_uid, p_id;
  end if;
  if j is null then
    select jsonb_build_object('collection', t.collection, 'id', t.id, 'data', '{}'::jsonb, 'deleted', true, 'version', t.version, 'seq', t.seq,
                              'updated_at', t.updated_at, 'device_id', t.device_id)
      into j from public.deleted_items t where t.user_id = p_uid and t.collection = p_coll and t.id = p_id;
  end if;
  return j;
end $$;

-- Version of an item (live row or tombstone), locking it for the rest of the transaction; null when the server never had it.
create or replace function public._lock_version(p_uid uuid, p_coll text, p_id text) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare reg public._sync_registry; v bigint;
begin
  select * into reg from public._sync_registry where collection = p_coll;
  execute format('select version from public.%I where user_id = $1 and %I = $2 for update', reg.table_name, reg.key_col) into v using p_uid, p_id;
  if v is null then
    select t.version into v from public.deleted_items t where t.user_id = p_uid and t.collection = p_coll and t.id = p_id for update;
  end if;
  return v;
end $$;

-- All changes of one user after p_after, ordered by seq, as RemoteRows. p_limit null = all. p_live_only skips tombstones (backups).
-- Each table contributes at most p_limit rows through its (user_id, seq) index before any JSON is built.
create or replace function public._changes(p_uid uuid, p_after bigint, p_limit int, p_live_only boolean default false)
returns table (collection text, id text, data jsonb, deleted boolean, version bigint, seq bigint, updated_at timestamptz, device_id text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare q text;
begin
  select string_agg(format($f$(select %L::text, t.%I::text, public.%I(t) || coalesce(t.extra, '{}'::jsonb), false, t.version, t.seq, t.updated_at, t.device_id
                              from (select * from public.%I x where x.user_id = $1 and x.seq > $2 order by x.seq limit $3) t)$f$,
                           r.collection, r.key_col, r.to_json_fn, r.table_name), ' union all ' order by r.collection) into q from public._sync_registry r;
  if not p_live_only then
    q := q || $f$ union all (select d.collection, d.id, '{}'::jsonb, true, d.version, d.seq, d.updated_at, d.device_id
                             from public.deleted_items d where d.user_id = $1 and d.seq > $2 order by d.seq limit $3)$f$;
  end if;
  return query execute 'select * from (' || q || ') u order by 6 limit $3' using p_uid, p_after, p_limit;
end $$;
revoke all on function public._write_item(uuid, text, text, jsonb, boolean, text), public._envelope(uuid, text, text),
  public._lock_version(uuid, text, text), public._changes(uuid, bigint, int, boolean) from public, anon, authenticated;

-- ===================================================================================================================
-- 6. COPY public.records -> typed tables (public.records itself is not changed). Every row goes through the same
-- _write_item as a normal push, then gets its original version, seq and timestamps back, so every device's cursor and
-- versions stay valid. Deleted rows become deleted_items with their version. A row that cannot be mapped is listed in
-- migration_skipped (and section 7 then aborts the whole run).
-- ===================================================================================================================
lock table public.records in share row exclusive mode;     -- no writes to records while we copy (released at commit)
select set_config('ledger.migrating', '1', true);

do $m$
declare r public.records; reg public._sync_registry;
begin
  for r in select * from public.records order by seq loop
    begin
      if r.deleted then
        insert into public.deleted_items (user_id, collection, id, version, seq, device_id, created_at, updated_at)
        values (r.user_id, r.collection, r.id, r.version, r.seq, r.device_id, r.created_at, r.updated_at)
        on conflict (user_id, collection, id) do nothing;
      else
        select * into reg from public._sync_registry where collection = r.collection;
        if not found then raise exception 'unknown collection %', r.collection using errcode = 'LD001'; end if;
        perform public._write_item(r.user_id, r.collection, r.id, r.data, false, r.device_id);
        execute format('update public.%I set version = $3, seq = $4, created_at = $5, updated_at = $6 where user_id = $1 and %I = $2', reg.table_name, reg.key_col)
          using r.user_id, r.id, r.version, r.seq, r.created_at, r.updated_at;
      end if;
    exception when others then
      insert into public.migration_skipped (user_id, collection, id, reason) values (r.user_id, r.collection, r.id, sqlstate || ': ' || sqlerrm);
    end;
  end loop;
end $m$;

select set_config('ledger.migrating', '0', true);
select setval('public.sync_seq', greatest((select last_value from public.sync_seq), coalesce((select max(seq) from public.records), 0)));

-- ===================================================================================================================
-- 7. VERIFICATION: every row of public.records must come back identical (same data, version and seq); every deleted row
-- must be a tombstone with the same version. Any difference aborts the WHOLE run (nothing is changed).
-- ===================================================================================================================
create or replace function public.verify_migration()
returns table (collection text, records_live bigint, typed_live bigint, live_missing bigint, live_different bigint,
               records_deleted bigint, tombstones bigint, tombstones_missing bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  with users as (select distinct user_id from public.records),
  typed as (select u.user_id, c.* from users u cross join lateral public._changes(u.user_id, 0, null, true) c),
  live as (
    select coalesce(s.collection, t.collection) as coll,
           count(s.id) as src_n, count(t.id) as typed_n,
           count(s.id) filter (where t.id is null) as miss,
           count(s.id) filter (where t.id is not null and (t.data is distinct from s.data or t.version <> s.version or t.seq <> s.seq)) as diff
      from (select * from public.records where not deleted) s
      full join typed t on t.user_id = s.user_id and t.collection = s.collection and t.id = s.id
     group by 1),
  dead as (
    select r.collection as coll, count(*) as n,
           count(*) filter (where not exists (select 1 from public.deleted_items d where d.user_id = r.user_id and d.collection = r.collection
                                                and d.id = r.id and d.version = r.version and d.seq = r.seq)) as miss
      from public.records r where r.deleted group by 1),
  colls as (select coll from live union select coll from dead)
  select c.coll, coalesce(l.src_n, 0), coalesce(l.typed_n, 0), coalesce(l.miss, 0), coalesce(l.diff, 0),
         coalesce(d.n, 0), (select count(*) from public.deleted_items x where x.collection = c.coll), coalesce(d.miss, 0)
    from colls c left join live l on l.coll = c.coll left join dead d on d.coll = c.coll order by 1 $$;
revoke all on function public.verify_migration() from public, anon, authenticated;

-- rows whose `extra` is not empty, per table (for reading the report; not an error)
create or replace function public.extra_usage() returns table (table_name text, rows_with_extra bigint, fields text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r public._sync_registry;
begin
  for r in select * from public._sync_registry order by 1 loop
    return query execute format($f$select %L::text, count(*), string_agg(distinct k, ', ') from public.%I t
                                   left join lateral jsonb_object_keys(coalesce(t.extra, '{}'::jsonb)) k on true where t.extra is not null$f$, r.table_name, r.table_name);
  end loop;
end $$;
revoke all on function public.extra_usage() from public, anon, authenticated;

do $$
declare bad text;
begin
  select string_agg(format('%s: %s live missing, %s live different, %s deleted missing', v.collection, v.live_missing, v.live_different, v.tombstones_missing), '; ')
    into bad from public.verify_migration() v where v.live_missing > 0 or v.live_different > 0 or v.tombstones_missing > 0;
  if bad is null then
    select string_agg(format('%s/%s: %s', s.collection, s.id, s.reason), '; ') into bad from public.migration_skipped s;
  end if;
  if bad is not null then
    raise exception 'Typed-table copy is not exact, NOTHING was changed: %', left(bad, 3000);
  end if;
end $$;

-- ===================================================================================================================
-- 8. CUTOVER: the typed tables are the source of truth from here on. Same RPC contract as before.
-- ===================================================================================================================

-- push_records: same request and response as 0003/0006 (ok / conflict / gone / rejected). Per-user lock, one
-- sub-transaction per item, base_version must equal the server version (live row or tombstone).
create or replace function public.push_records(p_items jsonb, p_device_id text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid(); v_n int; v_i int; v_item jsonb; v_out jsonb := '[]'::jsonb;
  v_coll text; v_id text; v_data jsonb; v_deleted boolean; v_base bigint; v_dev text := left(p_device_id, 100);
  v_status text; v_reason text; v_row jsonb; v_ver bigint;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'p_items must be a JSON array' using errcode = '22023'; end if;
  v_n := jsonb_array_length(p_items);
  if v_n > 500 then raise exception 'batch too large: % items (max 500)', v_n using errcode = '54000'; end if;
  if v_n = 0 then return '[]'::jsonb; end if;

  perform pg_advisory_xact_lock(hashtextextended('ledger:records:' || v_uid::text, 0));   -- one writer per user (same key as backups)

  for v_i in 0 .. v_n - 1 loop
    v_item := p_items -> v_i;
    v_coll := null; v_id := null; v_status := null; v_reason := null; v_row := null;
    begin
      if jsonb_typeof(v_item) <> 'object' then raise exception 'item is not an object' using errcode = 'LD001'; end if;
      if jsonb_typeof(v_item -> 'collection') = 'string' then v_coll := v_item ->> 'collection'; end if;
      if jsonb_typeof(v_item -> 'id') = 'string' then v_id := v_item ->> 'id'; end if;
      if v_coll is null or not exists (select 1 from public._sync_registry g where g.collection = v_coll) then raise exception 'unknown collection' using errcode = 'LD001'; end if;
      -- same rule as the app (src/lib/validate.ts idOk): 1..200 characters (NUL cannot reach Postgres at all)
      if v_id is null or char_length(v_id) < 1 or char_length(v_id) > 200 then
        raise exception 'invalid id (1..200 characters)' using errcode = 'LD001'; end if;
      if jsonb_typeof(v_item -> 'base_version') is distinct from 'number' or (v_item ->> 'base_version') !~ '^[0-9]+$' then
        raise exception 'base_version must be a non-negative integer' using errcode = 'LD001'; end if;
      v_base := (v_item ->> 'base_version')::bigint;
      if not (v_item ? 'deleted') or jsonb_typeof(v_item -> 'deleted') = 'null' then v_deleted := false;
      elsif jsonb_typeof(v_item -> 'deleted') = 'boolean' then v_deleted := (v_item ->> 'deleted')::boolean;
      else raise exception 'deleted must be a boolean' using errcode = 'LD001'; end if;
      v_data := case when v_deleted then '{}'::jsonb else v_item -> 'data' end;
      if jsonb_typeof(v_data) is distinct from 'object' then raise exception 'data must be a JSON object' using errcode = 'LD001'; end if;
      if octet_length(v_data::text) > 600000 then raise exception 'data too large (% bytes, max 600000)', octet_length(v_data::text) using errcode = 'LD001'; end if;

      v_ver := public._lock_version(v_uid, v_coll, v_id);
      if v_ver is null then
        if v_base = 0 then
          perform public._write_item(v_uid, v_coll, v_id, v_data, v_deleted, v_dev);
          v_status := 'ok'; v_row := public._envelope(v_uid, v_coll, v_id);
        else
          v_status := 'gone';
        end if;
      elsif v_ver = v_base then
        perform public._write_item(v_uid, v_coll, v_id, v_data, v_deleted, v_dev);
        v_status := 'ok'; v_row := public._envelope(v_uid, v_coll, v_id);
      else
        v_status := 'conflict'; v_row := public._envelope(v_uid, v_coll, v_id);
      end if;
    exception when others then
      -- validation errors (LD001, 22xxx data, 23xxx CHECK/NOT NULL/FK) = 'rejected' (this item only, rolled back);
      -- anything else is transient: fail the call so the client retries.
      if sqlstate = 'LD001' or sqlstate like '22%' or sqlstate like '23%' then
        v_status := 'rejected'; v_reason := sqlerrm; v_row := null;
      else raise; end if;
    end;
    v_out := v_out || jsonb_build_array(
      jsonb_build_object('collection', v_coll, 'id', v_id, 'status', v_status)
      || case when v_row is not null then jsonb_build_object('row', v_row) else '{}'::jsonb end
      || case when v_reason is not null then jsonb_build_object('reason', v_reason) else '{}'::jsonb end);
  end loop;
  return v_out;
end $$;
revoke all on function public.push_records(jsonb, text) from public, anon, authenticated;
grant execute on function public.push_records(jsonb, text) to authenticated;

-- pull_changes: replaces  select ... from records where seq > :cursor order by seq limit :n
create or replace function public.pull_changes(p_after bigint default 0, p_limit int default 1000)
returns table (collection text, id text, data jsonb, deleted boolean, version bigint, seq bigint, updated_at timestamptz, device_id text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  return query select * from public._changes(v_uid, coalesce(p_after, 0), least(greatest(coalesce(p_limit, 1000), 1), 1000), false);
end $$;
revoke all on function public.pull_changes(bigint, int) from public, anon, authenticated;
grant execute on function public.pull_changes(bigint, int) to authenticated;

-- backups: record_backups and its payload [{collection,id,data,version}] are unchanged, so old snapshots stay restorable.
create or replace function public._snapshot_user(p_uid uuid, p_kind text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_payload jsonb; v_count int; v_day date := (now() at time zone 'utc')::date; v_old int;
begin
  select coalesce(jsonb_agg(jsonb_build_object('collection', c.collection, 'id', c.id, 'data', c.data, 'version', c.version) order by c.collection, c.id), '[]'::jsonb), count(*)
    into v_payload, v_count from public._changes(p_uid, 0, null, true) c;
  if p_kind = 'daily' then
    -- never replace today's good snapshot by a much smaller one (< 80% of its rows)
    select b.row_count into v_old from public.record_backups b where b.user_id = p_uid and b.kind = 'daily' and b.taken_on = v_day;
    if v_old is not null and v_count < v_old * 0.8 then
      return jsonb_build_object('taken_on', v_day, 'row_count', v_old, 'kept_existing', true);
    end if;
    insert into public.record_backups (user_id, taken_on, kind, payload, row_count, created_at)
    values (p_uid, v_day, 'daily', v_payload, v_count, clock_timestamp())
    on conflict (user_id, taken_on) where kind = 'daily'
    do update set payload = excluded.payload, row_count = excluded.row_count, created_at = excluded.created_at;
  else
    insert into public.record_backups (user_id, taken_on, kind, payload, row_count, created_at) values (p_uid, v_day, p_kind, v_payload, v_count, clock_timestamp());
  end if;
  return jsonb_build_object('taken_on', v_day, 'row_count', v_count);
end $$;

-- restore: a pre-restore safety snapshot first; live items missing from the snapshot are deleted; snapshot items are written
-- through _write_item (same mapping as push). Items already identical are left alone. Items that no longer fit the tables are skipped.
create or replace function public.restore_backup(p_date date, p_kind text default 'daily') returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_payload jsonb; v_n int := 0; v_skipped int := 0; reg public._sync_registry; e jsonb; k text; v_cur jsonb;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ledger:records:' || v_uid::text, 0));
  select payload into v_payload from public.record_backups where user_id = v_uid and taken_on = p_date and kind = p_kind order by created_at desc limit 1;
  if not found then raise exception 'no % backup for %', p_kind, p_date using errcode = 'P0002'; end if;
  perform public._snapshot_user(v_uid, 'pre-restore');
  for reg in select * from public._sync_registry loop
    for k in execute format('select t.%I::text from public.%I t where t.user_id = $1
                              and not (t.%I::text = any (array(select x ->> ''id'' from jsonb_array_elements($2) x where x ->> ''collection'' = %L)))',
                            reg.key_col, reg.table_name, reg.key_col, reg.collection) using v_uid, v_payload loop
      perform public._write_item(v_uid, reg.collection, k, '{}'::jsonb, true, 'restore'); v_n := v_n + 1;
    end loop;
  end loop;
  for e in select * from jsonb_array_elements(v_payload) loop
    begin
      v_cur := public._envelope(v_uid, e ->> 'collection', e ->> 'id');
      if v_cur is not null and not (v_cur ->> 'deleted')::boolean and v_cur -> 'data' = e -> 'data' then continue; end if;
      perform public._write_item(v_uid, e ->> 'collection', e ->> 'id', e -> 'data', false, 'restore'); v_n := v_n + 1;
    exception when others then
      if sqlstate = 'LD001' or sqlstate like '22%' or sqlstate like '23%' then v_skipped := v_skipped + 1; else raise; end if;
    end;
  end loop;
  if v_skipped > 0 then raise notice 'restore_backup: skipped % item(s) that no longer fit the tables', v_skipped; end if;
  return v_n;
end $$;

create or replace function public.run_nightly_backup() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare u uuid; n int := 0; q text;
begin
  select string_agg(format('select user_id from public.%I', table_name), ' union ') into q from public._sync_registry;
  for u in execute q loop
    begin perform public._snapshot_user(u, 'daily'); n := n + 1;
    exception when others then raise warning 'nightly backup failed for %: %', u, sqlerrm; end;
  end loop;
  delete from public.record_backups where taken_on < (now() at time zone 'utc')::date - 14;
  return n;
end $$;

-- purge: tombstones older than 90 days that a later daily snapshot already excludes; remember their last version (floor)
create or replace function public.purge_tombstones() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  with gone as (
    delete from public.deleted_items d where d.updated_at < now() - interval '90 days'
       and exists (select 1 from public.record_backups b where b.user_id = d.user_id and b.kind = 'daily' and b.created_at > d.updated_at)
    returning d.user_id, d.collection, d.id, d.version),
  fl as (
    insert into public.record_tombstone_floor (user_id, collection, id, version) select user_id, collection, id, version from gone
    on conflict (user_id, collection, id) do update set version = greatest(public.record_tombstone_floor.version, excluded.version) returning 1)
  select count(*) into n from gone;
  return n;
end $$;
revoke all on function public._snapshot_user(uuid, text), public.restore_backup(date, text), public.run_nightly_backup(), public.purge_tombstones() from public, anon, authenticated;
grant execute on function public.restore_backup(date, text) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.run_nightly_backup() to service_role;
    grant execute on function public.purge_tombstones() to service_role;
  end if;
end $$;

-- freeze the old table: read-only from now on (kept for rollback and audit)
create or replace function public._records_frozen() returns trigger language plpgsql as $$
begin raise exception 'public.records is frozen: Ledger now stores data in typed tables (see docs/SCHEMA.md)' using errcode = 'LD002'; end $$;
drop trigger if exists records_frozen on public.records;
create trigger records_frozen before insert or update or delete on public.records for each statement execute function public._records_frozen();

-- Lock every internal helper (name starting with _): Postgres grants EXECUTE on new functions to PUBLIC, and the SECURITY DEFINER
-- _apply_* functions take a user id as an argument, so a client calling them directly could write another user's rows.
-- (Added 2026-12-03 after review; applied to production as a hotfix the same night.) Clients keep push_records, pull_changes and the backup RPCs.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- ===================================================================================================================
-- 9. REPORT (the SQL editor shows the result of the last statement). Expect every *_missing / *_different column = 0.
-- ===================================================================================================================
select v.collection, v.records_live, v.typed_live, v.live_missing, v.live_different, v.records_deleted, v.tombstones, v.tombstones_missing,
       coalesce(e.rows_with_extra, 0) as rows_with_extra, e.fields as extra_fields
  from public.verify_migration() v
  left join public._sync_registry g on g.collection = v.collection
  left join public.extra_usage() e on e.table_name = g.table_name
 order by 1;

-- ======== migrations/0009_drop_legacy_records.sql ========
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

-- ======== migrations/0010_couples.sql ========
-- 0010: couple mode. Two people, each with their own account and data, link with a one-time invite code.
--   * moods       : a new personal collection (mood check-ins), synced like every other typed table.
--   * habits      : new column must_do (the app's Habit.mustDo).
--   * couples     : one active link per person; either can unlink (ended_at). An ended couple stays readable to both (read-only archive).
--   * couple_invites : one-time codes, 48 h, used once. Failed attempts are rate limited.
--   * couple_items: the couple's SHARED data (reward ladder, shared tasks and habits, cheers, notes, challenges, jar, quests, weeks...).
--                   Both partners may write; same version rules as push_records.
--   * pull_partner: the partner's PERSONAL data, read-only and only these collections:
--                   habits, habitLogs, xp, workouts, wake, rejections, moods, meta. Never tasks, journal, books, entertainment, body...
-- Clients have no direct table access to any couple table: everything goes through the functions below (security definer, auth.uid()).
-- Safe to run more than once.

-- ===================================================================================================================
-- 1. moods (personal, typed, synced)
-- ===================================================================================================================
create table if not exists public.moods (
  user_id uuid not null references auth.users (id) on delete cascade,
  id ledger_id not null,                         -- 'mood:<date>:<slot>'
  mood_date ledger_date not null,
  slot text not null check (slot in ('morning','afternoon','evening','night')),
  mood smallint not null check (mood between 1 and 5),
  word text check (char_length(word) <= 60),
  logged_at timestamptz,
  extra ledger_extra,
  version bigint not null default 1, seq bigint not null, device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists moods_date on public.moods (user_id, mood_date);

create or replace function public._to_json_moods(r public.moods) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object('id', r.id, 'date', public._d(r.mood_date), 'slot', r.slot, 'mood', r.mood, 'word', r.word,
                                              'at', public._ts(r.logged_at))) $$;
create or replace function public._apply_moods(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._jid(d, p_id);
  insert into public.moods as t (user_id, id, mood_date, slot, mood, word, logged_at, extra, device_id)
  values (p_uid, p_id, public._jdate(d, 'date'), public._jtext(d, 'slot'), public._jnum(d, 'mood'), public._jtext(d, 'word', false), public._jts(d, 'at', false), null, p_dev)
  on conflict (user_id, id) do update set mood_date = excluded.mood_date, slot = excluded.slot, mood = excluded.mood, word = excluded.word,
    logged_at = excluded.logged_at, extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;

insert into public._sync_registry (collection, table_name, key_col, to_json_fn, apply_fn) values ('moods', 'moods', 'id', '_to_json_moods', '_apply_moods')
on conflict (collection) do update set table_name = excluded.table_name, key_col = excluded.key_col, to_json_fn = excluded.to_json_fn, apply_fn = excluded.apply_fn;

create unique index if not exists moods_user_seq on public.moods (user_id, seq);
drop trigger if exists moods_sync on public.moods;
create trigger moods_sync before insert or update on public.moods for each row execute function public._sync_before_write('moods', 'id');
alter table public.moods drop constraint if exists moods_version_pos;
alter table public.moods add constraint moods_version_pos check (version >= 1);
alter table public.moods enable row level security;
revoke all on public.moods from public, anon, authenticated;
grant select on public.moods to authenticated;
drop policy if exists "moods select own" on public.moods;
create policy "moods select own" on public.moods for select to authenticated using (auth.uid() = user_id);
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'moods') then
    alter publication supabase_realtime add table public.moods;
  end if;
end $$;

-- ===================================================================================================================
-- 2. habits.must_do
-- ===================================================================================================================
alter table public.habits add column if not exists must_do boolean;

create or replace function public._to_json_habits(r public.habits) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', r.id, 'name', r.name, 'stat', r.stat, 'xp', r.xp, 'minimum', r.minimum, 'archived', r.archived, 'mustDo', r.must_do,
    'cadence', case r.cadence_type when 'daily'  then jsonb_build_object('type', 'daily')
                                   when 'weekly' then jsonb_build_object('type', 'weekly', 'perWeek', r.cadence_per_week)
                                   else jsonb_build_object('type', 'days', 'days', to_jsonb(r.cadence_days)) end,
    'unit', case when r.unit_label is null and r.unit_target is null then null else jsonb_build_object('label', r.unit_label, 'target', r.unit_target) end)) $$;
create or replace function public._apply_habits(p_uid uuid, p_id text, d jsonb, p_dev text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare cad jsonb := public._jobj(d, 'cadence'); un jsonb := public._jobj(d, 'unit', false); ct text := public._jtext(cad, 'type');
        pw numeric; dy smallint[]; ul text; ut numeric;
begin
  perform public._jid(d, p_id);
  if ct = 'weekly' then pw := public._jnum(cad, 'perWeek');
  elsif ct = 'days' then dy := public._jdays(cad, 'days');
  elsif ct <> 'daily' then raise exception 'cadence.type must be daily, weekly or days' using errcode = 'LD001'; end if;
  if un is not null then ul := public._jtext(un, 'label'); ut := public._jnum(un, 'target'); end if;
  insert into public.habits as t (user_id, id, name, stat, xp, minimum, archived, must_do, cadence_type, cadence_per_week, cadence_days, unit_label, unit_target, extra, device_id)
  values (p_uid, p_id, public._jtext(d, 'name'), public._jtext(d, 'stat'), public._jnum(d, 'xp'), public._jtext(d, 'minimum', false), public._jbool(d, 'archived', false),
          public._jbool(d, 'mustDo', false), ct, pw, dy, ul, ut, null, p_dev)
  on conflict (user_id, id) do update set name = excluded.name, stat = excluded.stat, xp = excluded.xp, minimum = excluded.minimum, archived = excluded.archived,
    must_do = excluded.must_do, cadence_type = excluded.cadence_type, cadence_per_week = excluded.cadence_per_week, cadence_days = excluded.cadence_days,
    unit_label = excluded.unit_label, unit_target = excluded.unit_target, extra = null, device_id = coalesce(excluded.device_id, t.device_id);
end $$;
-- a habit that carried mustDo before this column existed has it in `extra`: move it into the column (quietly: same logical item, no new version)
do $$ begin
  perform set_config('ledger.quiet', '1', true);
  update public.habits set must_do = (extra ->> 'mustDo')::boolean, extra = nullif(extra - 'mustDo', '{}'::jsonb)
   where extra ? 'mustDo' and jsonb_typeof(extra -> 'mustDo') = 'boolean';
  perform set_config('ledger.quiet', '0', true);
end $$;

-- ===================================================================================================================
-- 3. couples and invites
-- ===================================================================================================================
create table if not exists public.couples (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users (id) on delete cascade,   -- who created the invite
  user_b uuid not null references auth.users (id) on delete cascade,   -- who accepted it
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid,
  constraint couples_two_people check (user_a <> user_b)
);
create unique index if not exists couples_active_a on public.couples (user_a) where ended_at is null;
create unique index if not exists couples_active_b on public.couples (user_b) where ended_at is null;

create table if not exists public.couple_invites (
  code text primary key check (code ~ '^[A-Z2-9]{6}$'),
  inviter uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_by uuid references auth.users (id) on delete set null,
  used_at timestamptz
);
create index if not exists couple_invites_inviter on public.couple_invites (inviter);

create table if not exists public.couple_invite_attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists couple_invite_attempts_user on public.couple_invite_attempts (user_id, at);

-- shared items: one row per item, the app's JSON as-is (small, few rows; both partners write them)
create table if not exists public.couple_items (
  couple_id uuid not null references public.couples (id) on delete cascade,
  collection text not null check (collection in ('rewards','tasks','habits','habitLogs','cheers','gratitude','challenges','checks',
                                                  'jar','quests','weeks','bets','reviews','rescues')),
  id ledger_id not null,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 20000),
  deleted boolean not null default false,
  author uuid references auth.users (id) on delete set null,
  version bigint not null default 1 check (version >= 1),
  seq bigint not null,
  device_id text check (char_length(device_id) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (couple_id, collection, id)
);
create unique index if not exists couple_items_seq on public.couple_items (couple_id, seq);

create or replace function public._couple_item_before_write() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.seq := nextval('public.sync_seq');
  new.updated_at := clock_timestamp();
  if tg_op = 'INSERT' then new.version := 1; new.created_at := coalesce(new.created_at, now());
  else new.version := old.version + 1; new.created_at := old.created_at; end if;
  return new;
end $$;
drop trigger if exists couple_items_sync on public.couple_items;
create trigger couple_items_sync before insert or update on public.couple_items for each row execute function public._couple_item_before_write();

-- no direct access for clients: everything goes through the functions below
do $$
declare t text;
begin
  foreach t in array array['couples','couple_invites','couple_invite_attempts','couple_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ===================================================================================================================
-- 4. functions
-- ===================================================================================================================

-- the active couple of a user (null when not linked)
create or replace function public._active_couple(p_uid uuid) returns public.couples
language sql stable security definer set search_path = public, pg_temp as $$
  select c.* from public.couples c where c.ended_at is null and (c.user_a = p_uid or c.user_b = p_uid) limit 1 $$;
-- the couple whose shared items a user reads: the active one, else the most recent ended one (read-only archive)
create or replace function public._readable_couple(p_uid uuid) returns public.couples
language sql stable security definer set search_path = public, pg_temp as $$
  select c.* from public.couples c where (c.user_a = p_uid or c.user_b = p_uid)
   order by (c.ended_at is null) desc, coalesce(c.ended_at, c.created_at) desc limit 1 $$;
create or replace function public._partner_of(c public.couples, p_uid uuid) returns uuid language sql immutable as $$
  select case when c.user_a = p_uid then c.user_b else c.user_a end $$;
create or replace function public._display_name(p_uid uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select nullif(trim(s.display_name), '') from public.settings s where s.user_id = p_uid), 'Partner') $$;

-- couple_status() -> {linked, couple_id, partner_id, partner_name, since, ended_at, archive, invite}
create or replace function public.couple_status() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); c public.couples; inv public.couple_invites; p uuid;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  c := public._readable_couple(v_uid);
  select * into inv from public.couple_invites i where i.inviter = v_uid and i.used_at is null and i.expires_at > now() order by i.created_at desc limit 1;
  if c.id is null then
    return jsonb_build_object('linked', false, 'invite', case when inv.code is null then null else jsonb_build_object('code', inv.code, 'expires_at', inv.expires_at) end);
  end if;
  p := public._partner_of(c, v_uid);
  return jsonb_build_object('linked', c.ended_at is null, 'couple_id', c.id, 'partner_id', p, 'partner_name', public._display_name(p),
    'since', c.created_at, 'ended_at', c.ended_at, 'archive', c.ended_at is not null,
    'invite', case when c.ended_at is null or inv.code is null then null else jsonb_build_object('code', inv.code, 'expires_at', inv.expires_at) end);
end $$;

-- create_invite() -> {code, expires_at}. One open code per person (a new one replaces it). Not while linked.
create or replace function public.create_invite() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_code text; v_exp timestamptz := now() + interval '48 hours'; n int := 0;
        alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; h text;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if (public._active_couple(v_uid)).id is not null then raise exception 'You are already linked. Unlink first.' using errcode = 'LD002'; end if;
  delete from public.couple_invites where inviter = v_uid and used_at is null;
  loop
    -- 6 characters from a 32-letter alphabet (no 0/O/1/I), from a random UUID (strong randomness, no extension needed)
    h := replace(gen_random_uuid()::text, '-', '');
    v_code := '';
    for i in 0..5 loop v_code := v_code || substr(alphabet, 1 + (('x' || substr(h, 1 + i * 2, 2))::bit(8)::int % 32), 1); end loop;
    begin
      insert into public.couple_invites (code, inviter, expires_at) values (v_code, v_uid, v_exp);
      exit;
    exception when unique_violation then
      n := n + 1; if n > 10 then raise; end if;
    end;
  end loop;
  return jsonb_build_object('code', v_code, 'expires_at', v_exp);
end $$;

-- accept_invite(code) -> couple_status(), or {error} for a wrong / used / expired code (returned, not raised, so the failed attempt is
-- recorded: a raise would roll the attempt back and the rate limit would never count). 10 wrong codes per hour at most.
create or replace function public.accept_invite(p_code text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); inv public.couple_invites; v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if (select count(*) from public.couple_invite_attempts a where a.user_id = v_uid and a.at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many wrong codes. Try again in an hour.' using errcode = 'LD002';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ledger:couples', 0));   -- link one pair at a time: no person can end up in two couples
  select * into inv from public.couple_invites i where i.code = v_code for update;
  if inv.code is null or inv.used_at is not null or inv.expires_at <= now() then
    insert into public.couple_invite_attempts (user_id) values (v_uid);
    return jsonb_build_object('error', 'That code is not valid (wrong, used or expired).');
  end if;
  if inv.inviter = v_uid then raise exception 'That is your own code: send it to your partner.' using errcode = 'LD002'; end if;
  if (public._active_couple(v_uid)).id is not null then raise exception 'You are already linked. Unlink first.' using errcode = 'LD002'; end if;
  if (public._active_couple(inv.inviter)).id is not null then raise exception 'That person is already linked.' using errcode = 'LD002'; end if;
  update public.couple_invites set used_by = v_uid, used_at = now() where code = inv.code;
  delete from public.couple_invites where used_at is null and inviter in (v_uid, inv.inviter);
  insert into public.couples (user_a, user_b) values (inv.inviter, v_uid);
  return public.couple_status();
end $$;

-- unlink() -> couple_status(). Either partner. Shared items stay readable to both as an archive.
create or replace function public.unlink_couple() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); c public.couples;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  c := public._active_couple(v_uid);
  if c.id is null then raise exception 'You are not linked.' using errcode = 'LD002'; end if;
  update public.couples set ended_at = now(), ended_by = v_uid where id = c.id;
  return public.couple_status();
end $$;

-- the partner collections a linked partner may read
create or replace function public._partner_collections() returns text[] language sql immutable as $$
  select array['habits','habitLogs','xp','workouts','wake','rejections','moods','meta'] $$;

-- pull_partner(after, limit): the partner's visible personal data after the cursor, as RemoteRows (read-only). Linked couples only.
create or replace function public.pull_partner(p_after bigint default 0, p_limit int default 1000)
returns table (collection text, id text, data jsonb, deleted boolean, version bigint, seq bigint, updated_at timestamptz, device_id text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); c public.couples;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  c := public._active_couple(v_uid);
  if c.id is null then return; end if;
  return query select x.* from public._changes(public._partner_of(c, v_uid), coalesce(p_after, 0), null, false) x
                where x.collection = any (public._partner_collections())
                order by x.seq limit least(greatest(coalesce(p_limit, 1000), 1), 1000);
end $$;

-- pull_couple(after, limit): shared items after the cursor ({collection,id,data,deleted,version,seq,updated_at,device_id,author})
create or replace function public.pull_couple(p_after bigint default 0, p_limit int default 1000)
returns table (collection text, id text, data jsonb, deleted boolean, version bigint, seq bigint, updated_at timestamptz, device_id text, author uuid)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); c public.couples;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  c := public._readable_couple(v_uid);
  if c.id is null then return; end if;
  return query select i.collection, i.id::text, i.data, i.deleted, i.version, i.seq, i.updated_at, i.device_id, i.author
                 from public.couple_items i where i.couple_id = c.id and i.seq > coalesce(p_after, 0)
                order by i.seq limit least(greatest(coalesce(p_limit, 1000), 1), 1000);
end $$;

-- push_couple(items, device): same contract as push_records (ok / conflict / rejected). Only while linked.
create or replace function public.push_couple(p_items jsonb, p_device_id text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); c public.couples; v_n int; v_i int; v_item jsonb; v_out jsonb := '[]'::jsonb;
        v_coll text; v_id text; v_data jsonb; v_deleted boolean; v_base bigint; v_cur public.couple_items; v_status text; v_reason text;
        v_row jsonb; v_dev text := left(p_device_id, 100);
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  c := public._active_couple(v_uid);
  if c.id is null then raise exception 'Not linked: shared items are read-only.' using errcode = 'LD002'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'p_items must be a JSON array' using errcode = '22023'; end if;
  v_n := jsonb_array_length(p_items);
  if v_n > 200 then raise exception 'batch too large: % items (max 200)', v_n using errcode = '54000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ledger:couple:' || c.id::text, 0));
  for v_i in 0 .. v_n - 1 loop
    v_item := p_items -> v_i; v_coll := null; v_id := null; v_status := null; v_reason := null; v_row := null;
    begin
      if jsonb_typeof(v_item) <> 'object' then raise exception 'item is not an object' using errcode = 'LD001'; end if;
      v_coll := v_item ->> 'collection'; v_id := v_item ->> 'id';
      if v_id is null or char_length(v_id) not between 1 and 200 then raise exception 'invalid id' using errcode = 'LD001'; end if;
      if jsonb_typeof(v_item -> 'base_version') is distinct from 'number' or (v_item ->> 'base_version') !~ '^[0-9]+$' then
        raise exception 'base_version must be a non-negative integer' using errcode = 'LD001'; end if;
      v_base := (v_item ->> 'base_version')::bigint;
      v_deleted := coalesce((v_item ->> 'deleted')::boolean, false);
      v_data := case when v_deleted then '{}'::jsonb else v_item -> 'data' end;
      if jsonb_typeof(v_data) is distinct from 'object' then raise exception 'data must be a JSON object' using errcode = 'LD001'; end if;
      select * into v_cur from public.couple_items i where i.couple_id = c.id and i.collection = v_coll and i.id = v_id for update;
      if (v_cur.id is null and v_base = 0) or (v_cur.id is not null and v_cur.version = v_base) then
        insert into public.couple_items as t (couple_id, collection, id, data, deleted, author, device_id, seq)
        values (c.id, v_coll, v_id, v_data, v_deleted, v_uid, v_dev, 0)
        on conflict (couple_id, collection, id) do update set data = excluded.data, deleted = excluded.deleted, author = excluded.author, device_id = excluded.device_id;
        v_status := 'ok';
      else
        v_status := 'conflict';
      end if;
      select jsonb_build_object('collection', i.collection, 'id', i.id, 'data', i.data, 'deleted', i.deleted, 'version', i.version, 'seq', i.seq,
                                'updated_at', i.updated_at, 'device_id', i.device_id, 'author', i.author)
        into v_row from public.couple_items i where i.couple_id = c.id and i.collection = v_coll and i.id = v_id;
    exception when others then
      if sqlstate = 'LD001' or sqlstate like '22%' or sqlstate like '23%' then v_status := 'rejected'; v_reason := sqlerrm; v_row := null;
      else raise; end if;
    end;
    v_out := v_out || jsonb_build_array(jsonb_build_object('collection', v_coll, 'id', v_id, 'status', v_status)
      || case when v_row is not null then jsonb_build_object('row', v_row) else '{}'::jsonb end
      || case when v_reason is not null then jsonb_build_object('reason', v_reason) else '{}'::jsonb end);
  end loop;
  return v_out;
end $$;

-- privileges: internal helpers locked, the six client functions granted
revoke all on function public._active_couple(uuid), public._readable_couple(uuid), public._partner_of(public.couples, uuid), public._display_name(uuid),
  public._partner_collections(), public._couple_item_before_write(), public._to_json_moods(public.moods), public._apply_moods(uuid, text, jsonb, text)
  from public, anon, authenticated;
revoke all on function public.couple_status(), public.create_invite(), public.accept_invite(text), public.unlink_couple(),
  public.pull_partner(bigint, int), public.pull_couple(bigint, int), public.push_couple(jsonb, text) from public, anon;
grant execute on function public.couple_status(), public.create_invite(), public.accept_invite(text), public.unlink_couple(),
  public.pull_partner(bigint, int), public.pull_couple(bigint, int), public.push_couple(jsonb, text) to authenticated;
