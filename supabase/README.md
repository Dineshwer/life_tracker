# Ledger database (Supabase Postgres)

The database is the source of truth for all tracked data; the browser holds a disposable cache.
Data lives in one typed table per collection (since 2026-12-03; table list and columns in `docs/SCHEMA.md`). Before that it was one generic
table, `public.records`; migrations 0001-0007 built it, 0008 moved everything to typed tables and 0009 removed it.

## Files

| File | Purpose |
|---|---|
| `migrations/0001_init.sql` | original `records` table (history) |
| `migrations/0002_records_upgrade.sql` | adds `version`, `seq`, `created_at`, `device_id`; backfills; constraints; trigger owning `seq`/`updated_at`/`version`; revokes direct writes; realtime |
| `migrations/0003_push_records.sql` | `push_records()`, the only write path |
| `migrations/0004_backups.sql` | `record_backups`, backup/restore/purge functions, pg_cron schedules |
| `migrations/0006_courses_collection.sql` | adds `courses` to the collection allow-list (CHECK, `push_records`, `_item_valid`) |
| `migrations/0007_report.sql` | read-only report on `records` (history; on a re-run its result is replaced by 0009's) |
| `migrations/0008_typed_tables.sql` | typed tables, `deleted_items`, `sync_seq`, `push_records`/`pull_changes`/backup functions on the typed tables, RLS, realtime, copy from `records` (applied 2026-12-03) |
| `migrations/0009_drop_legacy_records.sql` | removes `records`, `records_seq` and the functions that only served it, after checking every item has a copy; its result is what the SQL editor shows after `apply-all.sql` |
| `apply-all.sql` | all migrations concatenated, one paste |
| `schema.sql` | current full schema (same content as `apply-all.sql`) |

After editing or adding a migration run `npm run db:bundle` (`scripts/db-bundle.mjs`) to regenerate both files; `node scripts/db-bundle.mjs --check` (run by CI) fails if they are stale, and `tests/unit/db/db.test.ts` checks that both contain every migration verbatim. The two files differ only in their first header line. Optional: `SUPABASE_DB_URL=... npm run db:apply` applies new migrations from the command line and records them in `public.schema_migrations` (see `docs/DEPLOY.md`). The production database was set up by pasting SQL, so `schema_migrations` does not exist there.

## Apply

Supabase Dashboard -> SQL Editor -> New query -> paste `supabase/apply-all.sql` -> Run. Everything is idempotent: re-run it any time (also after enabling pg_cron). Running it again on the live typed database changes nothing (tested in `tests/unit/db/typed.test.ts`). The result shown is 0009's: `records_gone = true` plus row counts.

### pg_cron (nightly backup)
Dashboard -> Database -> Extensions -> enable `pg_cron`, then re-run `apply-all.sql`. Schedules created: `ledger-nightly-backup` at 03:15 UTC daily (`run_nightly_backup()`, which also deletes snapshots dated before today minus 14) and `ledger-purge-tombstones` Sundays 03:45 UTC (cron expressions `15 3 * * *` and `45 3 * * 0`). Verify: `select jobname, schedule from cron.job;` and `select * from cron.job_run_details order by start_time desc limit 5;`. Without pg_cron the app can still call `take_backup()` itself.

## Write-path security design
Clients (`authenticated`) have only `SELECT` on every table (RLS: own rows): the item tables, their child tables, `deleted_items` and `record_backups`. INSERT/UPDATE/DELETE are revoked, so versioning cannot be bypassed by a client bug. `push_records` and `pull_changes` are SECURITY DEFINER with `search_path = public, pg_temp`, check `auth.uid()` themselves and filter every statement by it. A BEFORE trigger on each table additionally owns `seq`, `updated_at` and `version` (even a manual UPDATE in the SQL editor bumps version/seq). Clients may execute only `push_records`, `pull_changes`, `take_backup`, `list_backups` and `restore_backup`. Maintenance functions (`run_nightly_backup`, `purge_tombstones`) are for cron/service role only. Every internal helper (name starting with `_`, e.g. `_snapshot_user`, `_changes`, `_apply_*`) has EXECUTE revoked from public/anon/authenticated: they take a user id and skip the checks (security fix, 2026-12-03).

Concurrency: a per-user advisory transaction lock serialises writers, so seq values commit in increasing order (a `seq > cursor` pull never skips a late-committing row) and two simultaneous pushes of one item cannot both win; rows are also locked `FOR UPDATE`.

Realtime: the 19 item tables and `deleted_items` are added to `supabase_realtime` (if the publication exists). The app subscribes to INSERT and UPDATE only, filtered by `user_id` (Supabase cannot filter DELETE events by user, so they would leak other users' ids). An event is only a nudge: the app then calls `pull_changes`.

## RPC reference (what the client uses)

`rpc pull_changes(p_after bigint default 0, p_limit int default 1000) -> rows {collection, id, data, deleted, version, seq, updated_at, device_id}`
All changes of the signed-in user with `seq > p_after`, across every item table plus `deleted_items` (as `deleted: true`, `data = {}`), ordered by `seq` (one shared sequence `public.sync_seq`). `p_limit` is clamped to 1..1000. No auth -> error 28000. `version` and `seq` are bigint (PostgREST returns JSON numbers).

`rpc push_records(p_items jsonb, p_device_id text default null) -> jsonb`
- `p_items`: array, max 500 (else error 54000), items `{collection, id, data, deleted, base_version}`; all fields required except `deleted` (default false). Non-array -> error 22023; no auth -> error 28000.
- Result: array in input order of `{collection, id, status, row?, reason?}`.
  - `ok`: `row` = new row. `base_version` 0 and item missing -> insert version 1; `base_version` = current version -> update, version+1.
  - `conflict`: nothing written; `row` = server's current row (also for base_version 0 on an existing item, including tombstones).
  - `gone`: base_version > 0 and item missing; no `row`.
  - `rejected`: `reason` text (unknown collection, id not 1..200 chars or has control chars, data not an object, data > 600000 bytes, bad base_version/deleted); no `row`. Do not retry.
  - `row` = `{collection,id,data,deleted,version,seq,updated_at,device_id}`.
- A delete removes the item row (child rows cascade) and writes `deleted_items`; it is returned with `deleted: true` and `data = {}`.

`rpc take_backup() -> {taken_on, row_count, throttled?}` live items only (payload `[{collection,id,data,version}]`, same format as before the typed tables); writes (overwrites) today's UTC `daily` snapshot, so it replaces the earlier copy of the same date. If a daily snapshot was written in the last 10 minutes it is returned instead with `throttled: true` (not an error).

`rpc list_backups(p_include_safety boolean default false) -> rows {taken_on, row_count, kind, created_at}` newest first; `kind` is `daily` or `pre-restore` (safety copies, hidden unless asked).

`rpc restore_backup(p_date date, p_kind text default 'daily') -> integer` first stores a `pre-restore` safety snapshot; live items absent from the snapshot are deleted (into `deleted_items`), snapshot items are written into the typed tables (resurrecting deleted ones); touched items get a new seq and version+1 so every device converges. Items already identical to the snapshot are not touched. Returns items touched. Error P0002 if no such backup.

Service/cron only: `run_nightly_backup() -> integer` (users backed up; deletes backups older than 14 days), `purge_tombstones() -> integer` (deletes tombstones older than 90 days that a later daily backup already covers).

`record_backups` has a surrogate `id` PK plus `kind`, with a unique index on `(user_id, taken_on) where kind = 'daily'`, so safety copies never overwrite each other.

## Migration order
Files run in file-name order. The SQL editor shows the result of the last statement, which is now 0009's check (`records_gone`, row counts). A new migration takes the next number (`0010_x.sql`); end it with a short read-only select if you want a report.

**Upgrade note (courses):** run `apply-all.sql` in the SQL Editor BEFORE deploying the app version that syncs `courses`. Until then the server rejects that collection and the engine treats an unknown collection as a permanent `rejected`.

## Behaviour notes
- Errors: only validation-class errors (LD001, SQLSTATE 22xxx, 23xxx) become `rejected`; any other error (serialization failure, lock timeout, ...) fails the whole `push_records` call so the client retries.
- Size limit: 600000 bytes of `data::text` (jsonb text form, slightly larger than `JSON.stringify`), checked in `push_records`. Beyond that, each column has its own type and CHECK rules (see `docs/SCHEMA.md`); a value that breaks them is `rejected`.
- Version floor: `purge_tombstones` records the purged item's last version in `record_tombstone_floor` (no client access); a recreated id starts at floor + 1, so stale devices get `conflict`.
- `take_backup` / the nightly job never replace today's daily snapshot with one that has < 80% of its rows (returned with `throttled: true`). `take_backup` also deletes the caller's backups older than 14 days.
- `restore_backup` skips snapshot items that no longer fit the tables (NOTICE with the count) instead of aborting.
- Sequence privileges are revoked from clients.

## Restore (manual, from the app or SQL)
From a signed-in client call `restore_backup(date)` (Settings > Backups does this). From the SQL editor `auth.uid()` is null, so the function raises `not authenticated` unless you impersonate the user in the same run: `select set_config('request.jwt.claim.sub','<uuid>',false); select public.restore_backup('2026-11-10');`. Only tested on PGlite, whose stand-in `auth.uid()` reads that setting; the real Supabase `auth.uid()` should also honour it but this was not run on a real project.

## Verify
```
select to_regclass('public.records') is null as records_gone;       -- must be true
select collection, count(*), max(seq) from public._changes('<user-uuid>', 0, null) group by 1;  -- items per collection (incl. deleted), as admin
select count(*) from deleted_items;
select taken_on, row_count, kind from record_backups order by 1 desc;
select jobname, schedule from cron.job;                              -- if pg_cron enabled
select has_table_privilege('authenticated','public.habits','INSERT'); -- must be false
select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '\_%'
   and has_function_privilege('authenticated', p.oid, 'EXECUTE'); -- must return no rows
```

## Tests
`npx vitest run tests/unit/db` (PGlite; harness API documented at the top of `tests/unit/db/harness.ts`). `typed.test.ts` covers the current schema. `db.test.ts` (and `tests/unit/review/db-review.test.ts`, `tests/unit/upgrade/*`) test the `records` era: they build the database only through 0007 (`createDb({ upTo: 'legacy' })` / `applyLegacySql`) and document that history. Never run against a real Postgres or Supabase (PGlite only; its `auth.uid()`, roles and `supabase_realtime` publication are stand-ins created by the harness), so run `apply-all.sql` once on a Supabase branch/project and use the Verify queries.
