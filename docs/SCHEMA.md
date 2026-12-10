# Ledger typed tables (migration 0008)

Status: APPLIED to production on 2026-12-03. 366 live rows and 208 deleted items were copied with 0 differences.
The SQL is `supabase/migrations/0008_typed_tables.sql` (the move) and `supabase/migrations/0009_drop_legacy_records.sql` (removes the old
table). 0008 ran in one transaction and would have aborted (changing nothing) if any row did not come back identical.

## Why
Before (until 2026-12-03): every item was one row of `public.records` with a `collection` name and a JSON blob. Hard to read and query when debugging.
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
| Old `records` table | Removed by 0009, together with `records_seq` and the functions that only served it. 0009 first checks that every item it held has a copy (typed table, `deleted_items` or `record_tombstone_floor`) and aborts otherwise. Safe to re-run. |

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
Internal: `_sync_registry` (collection -> table/functions). Gone with 0009: `records`, `records_seq`, `migration_skipped`, `verify_migration()`.

### `extra`
After a write, the server rebuilds the app's JSON from the columns and compares it with what the app sent. Any top-level field that differs
(an unknown field, an explicit `null`, a timestamp spelled differently, an unknown key inside a set) is stored as-is in `extra`, and the app
gets back exactly what it stored. On the live data `extra` is empty everywhere. `select * from public.extra_usage();` lists what is in it.

## Sync (unchanged for the app)
- **Push** `push_records(p_items, p_device_id)`: same request/response (`ok` / `conflict` / `gone` / `rejected`). `base_version` is compared
  with the live row's version, or the tombstone's. A delete removes the row (children cascade) and writes `deleted_items` with the next version;
  writing an item again continues its version line.
- **Pull** `pull_changes(p_after, p_limit)`: all tables plus `deleted_items` merged by `seq` (one shared sequence `public.sync_seq`), as
  `{collection,id,data,deleted,version,seq,updated_at,device_id}`. This is the app's only read path.
- **Realtime**: the 19 item tables and `deleted_items` are published. The app subscribes to INSERT and UPDATE only (Supabase cannot filter
  DELETE events by user, so they would leak other users' ids; a delete also writes `deleted_items`). An event is a nudge: the app fetches
  everything after the highest seq it has seen with `pull_changes` (src/sync/remote.ts). Polling (20 s when realtime is down, 60 s when live)
  stays the safety net.
- **Backups / restore / nightly / purge**: same schedules and rules, now reading and writing the typed tables. The snapshot format
  (`[{collection,id,data,version}]`) is unchanged, so snapshots taken before the move stay restorable.
- **Privileges**: clients have SELECT on their own rows (RLS) and no INSERT/UPDATE/DELETE. They may run `push_records`, `pull_changes`,
  `take_backup`, `list_backups`, `restore_backup`. All internal functions (names starting with `_`) have EXECUTE revoked from
  public/anon/authenticated, because they take a user id (security fix, 2026-12-03).

## Couple mode (migration 0010, applied 2026-12-10)
Two accounts link as a couple with a one-time invite code. Each keeps their own data; the partner can READ part of it.

| Piece | What it is |
|---|---|
| `moods` | New personal collection (mood check-ins, id `mood:<date>:<slot>`, slot morning/afternoon/evening/night, mood 1..5). Synced like every typed table. |
| `habits.must_do` | The app's `Habit.mustDo` (needed for a good day). |
| `couples` | `user_a` (made the invite), `user_b` (accepted), `ended_at`/`ended_by` when unlinked. One active couple per person (unique partial indexes + an advisory lock in `accept_invite`). |
| `couple_invites` | 6-character codes (alphabet without 0/O/1/I), valid 48 h, used once; one open code per person. |
| `couple_invite_attempts` | Wrong-code attempts; 10 per hour per person, then refused. |
| `couple_items` | The couple's SHARED items as JSON (`collection` in rewards, tasks, habits, habitLogs, cheers, gratitude, challenges, checks, jar, quests, weeks, bets, reviews, rescues; max 20 kB each), with `version`/`seq` like push_records and `author`. Shapes: `src/couple/items.ts`. |

Client functions (everything else is closed; no direct table access to any couple table):
- `couple_status()`, `create_invite()`, `accept_invite(code)` (a wrong code RETURNS `{error}` so the attempt is recorded), `unlink_couple()`.
- `pull_partner(after, limit)`: the partner's changes, only `habits, habitLogs, xp, workouts, wake, rejections, moods, meta`. Never tasks, journal, books, body, entertainment, kv. Empty when not linked.
- `pull_couple(after, limit)` / `push_couple(items, device)`: shared items; after an unlink the last couple's items stay readable (read-only archive), writes are refused.

Not in backups yet: `couple_items` (the personal snapshot covers moods and must_do). Live end-to-end check with the two test accounts: `node scripts/couple-live-check.mjs <test-users.env> [--setup] [--relink]`.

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
-- the exact JSON the app sees for one item (pull_changes needs a signed-in user; in the SQL editor use _changes as admin)
select data from public._changes('<user-uuid>', 0, null) where collection = 'habits' and id = 'read';
```

## Fresh setup
Paste `supabase/apply-all.sql` (all migrations 0001-0009) into the Supabase SQL editor and Run. On a fresh database 0008 has nothing to copy
and 0009 removes the empty `records`. Running it again on the live database is harmless (tested).

## Recovery
There is no rollback to `records` any more. Recover from a daily snapshot: in the app Settings > Backups > Restore, or in SQL
`restore_backup(date)` (see `docs/DATA.md`). Snapshots are kept 14 days (pg_cron job `ledger-nightly-backup`, 03:15 UTC). Deleted items are
purged after 90 days (`ledger-purge-tombstones`, Sundays 03:45 UTC) into `record_tombstone_floor`.

## Tests
`tests/unit/db/typed.test.ts`: fixtures round trip, sync semantics, RLS and function privileges, backup/restore, the copy from `records`,
the 0009 guard, re-running `apply-all.sql`, and the app adapter (including realtime nudges).
The rehearsal on real data (`LEDGER_EXPORT=/path/records.csv npx vitest run tests/unit/db/typed.test.ts`, never commit the file) needs a CSV
export of the old `public.records`. That table is gone, so this only works with an export made before 2026-12-03.
