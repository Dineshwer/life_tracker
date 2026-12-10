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
