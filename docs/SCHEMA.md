# Ledger typed tables (migration 0008)

Status: READY TO APPLY, not applied yet. The SQL is `supabase/drafts/0008_typed_tables.sql`. It runs in one transaction and aborts
(changing nothing) if any row would not come back identical. Tested on PGlite: every schema fixture, sync semantics, RLS, backups, the
real app adapter, and a rehearsal on a copy of the live data (574 rows: 366 live, 208 deleted, 0 differences). Not yet run on Supabase itself.

## Why
Before: every item was one row of `public.records` with a `collection` name and a JSON blob. Hard to read and query when debugging.
After: one table per kind of data with real columns (dates are dates, XP is a number, `stat` can only be body/mind/skill/discipline).
The app's data shape and the sync protocol do not change: the server converts JSON to columns on the way in and back on the way out.

## Owner decisions (2026-12-03)
| Question | Decision |
|---|---|
| Links between items (log -> habit, subtask -> task, block -> habit) | Indexed, not enforced. Sync may deliver a log before its habit. Parent/child data (workout sets, queue items, measurements, course lectures) uses real foreign keys. |
| Fields a column cannot hold | Kept in an `extra` jsonb column on every item table. Nothing is ever lost. |
| Deleted items | Carried over, in `deleted_items`. Item tables hold live data only. |
| Numbers | Decimals allowed (`numeric`), as in the app. |
| Body progress photos | Feature removed. No column (an old photo would land in `extra`). |
| Old `records` table | Frozen read-only at cutover. Rename to `records_legacy` after 2 weeks of clean running, drop after 3 months. |

## Tables
Every item table has `user_id` (-> auth.users, cascade), its id (primary key `(user_id, id)`), its own columns, then
`extra jsonb`, `version`, `seq`, `device_id`, `created_at`, `updated_at`. Server-owned: `version` (+1 per accepted write), `seq` (one
shared sequence `sync_seq`, the pull cursor), `updated_at`. A trigger sets them; nobody can choose them.

| App collection | Table | Columns (besides the common ones) |
|---|---|---|
| habits | `habits` | name, stat, xp, minimum, archived, cadence_type (daily/weekly/days), cadence_per_week, cadence_days[], unit_label, unit_target |
| habitLogs | `habit_logs` | habit_id, log_date, level (full/min), amount, note |
| tasks | `tasks` | title, done, done_at, task_date, context, tags[], parent_id, recurrence_every, recurrence_interval, horizon, effort, stat |
| blocks | `routine_blocks` | title, start_time, end_time, day_kind, kind, fixed, habit_id |
| workouts | `workouts` + `workout_sets` + `workout_queue_items` | workout_date, name, notes, plan_id, has_queue; sets: position, exercise, reps, weight, unit, note; queue: position, name, sets, reps, unit, demo, instructions, note, skipped, total, minutes |
| body | `body_log` + `body_measurements` | entry_date, weight_kg, measurements_set; measurements: name, value |
| journal | `journal_entries` | entry_date, body, kind, mood, energy |
| rewards | `rewards` | title, cost, claimed_at |
| xp | `xp_events` | event_date, stat, amount, reason, ref |
| books | `books` | title, author, status, kind, pages, page, started_on, finished_on, rating |
| conversations | `conversations` | convo_date, who, note |
| rejections | `rejections` | rejection_date, logged_at, what, who, note |
| videos | `saved_videos` | yt_id, title, tag, added_at, watched_at |
| channels | `channels` | handle, cid, topic, sub, name, about, list_name, origin |
| courses | `courses` + `course_lectures` | kind, title, author, topic, sub, list_name, origin, url, lecture_count, about, lectures_set, lectures_fetched_at; lectures: position, yt_id, title, duration_s |
| oneLogs | `one_logs` | log_date, exercise, sets, reps, effort |
| wake | `wake_log` | id = `wake:<date>`, wake_date, wake_time |
| meta | `settings` | one row per user: theme, skin, wake_time, weekend_wake, display_name, settled_through |
| kv | `preferences` | key, value (the app's own strings) |
| (any, deleted) | `deleted_items` | collection, id, version, seq, updated_at = when deleted |

Kept: `record_backups` (snapshot format unchanged, old snapshots stay restorable), `record_tombstone_floor`.
Internal: `_sync_registry` (collection -> table/functions), `migration_skipped` (must stay empty).

### `extra`
After a write, the server rebuilds the app's JSON from the columns and compares it with what the app sent. Any top-level field that differs
(an unknown field, an explicit `null`, a timestamp spelled differently, an unknown key inside a set) is stored as-is in `extra`, and the app
gets back exactly what it stored. On the live data `extra` is empty everywhere. `select * from public.extra_usage();` lists what is in it.

## Sync (unchanged for the app)
- **Push** `push_records(items, device_id)`: same request/response (`ok` / `conflict` / `gone` / `rejected`). `base_version` is compared
  with the live row's version, or the tombstone's. A delete removes the row (children cascade) and writes `deleted_items` with the next version;
  writing an item again continues its version line.
- **Pull** `pull_changes(after, limit)`: all tables plus `deleted_items` merged by `seq`, as `{collection,id,data,deleted,version,seq,...}`.
- **Realtime**: the item tables and `deleted_items` are published. An event is a nudge: the app fetches everything after the highest seq it has
  seen with `pull_changes` (src/sync/remote.ts). Polling stays the fallback. Before the migration the app keeps using `records` (it detects which).
- **Backups / restore / nightly / purge**: same schedules and rules, now reading and writing the typed tables.

## Debugging examples
```sql
-- today's XP per stat
select stat, sum(amount) from xp_events where event_date = current_date group by stat;
-- habit logs of the last week with habit names
select l.log_date, h.name, l.level from habit_logs l join habits h on h.user_id = l.user_id and h.id = l.habit_id
 where l.log_date > current_date - 7 order by 1;
-- orphans (logs whose habit is gone)
select l.* from habit_logs l left join habits h on h.user_id = l.user_id and h.id = l.habit_id where h.id is null;
-- what was deleted recently
select collection, id, updated_at from deleted_items order by updated_at desc limit 20;
-- the exact JSON the app sees for one item
select data from pull_changes(0, 1000) where collection = 'habits' and id = 'read';   -- as the user (or _changes(<uuid>, 0, null) as admin)
```

## How to apply (owner)
1. Deploy the app version that contains the new `src/sync/remote.ts` (it works before and after the migration).
2. In the app: Settings > Backups > **Back up now**.
3. Supabase > SQL Editor: paste all of `supabase/drafts/0008_typed_tables.sql`, Run.
   - Success: a table per collection with every `*_missing` and `live_different` = 0.
   - Failure: an error saying "NOTHING was changed" and which rows differ. Send it over; nothing needs undoing.
4. Open the app on each device; it syncs as usual.

**Rollback** (only if something is wrong after step 3 and before you rely on new data): `drop trigger records_frozen on public.records;` then
re-run `supabase/migrations/0006_courses_collection.sql` and `0004_backups.sql` (old push and backup functions). Writes made after the migration
exist only in the typed tables, so roll back early or not at all.

## Tests
`tests/unit/db/typed.test.ts`. Rehearsal on an export (never commit it):
`LEDGER_EXPORT=/path/records.csv npx vitest run tests/unit/db/typed.test.ts`. The CSV is the SQL editor export of
`select collection, id, data, deleted, version, seq, created_at, updated_at, device_id from public.records order by seq limit 100000;`
