#!/usr/bin/env node
/* Live check of couple mode against the real Supabase project, with two TEST accounts.
   Usage: node scripts/couple-live-check.mjs <path to test-users.env> [--setup] [--relink]
     --setup   give both test accounts a name, starter habits and today's logs (idempotent)
     --relink  unlink them first if linked, then link again with a fresh invite code
   Prints PASS/FAIL per check and exits 1 on any failure. Reads VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY from .env.local. */
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const envOf = (p) => Object.fromEntries(fs.readFileSync(p, 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
const app = envOf('.env.local'); const users = envOf(process.argv[2]);
const setup = process.argv.includes('--setup'); const relink = process.argv.includes('--relink');
// realtime is not used here; Node 20 has no WebSocket, so give it an inert one
class NoSocket { constructor() { this.readyState = 3; } close() {} send() {} }
const mk = () => createClient(app.VITE_SUPABASE_URL, app.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false }, realtime: { transport: NoSocket } });
const A = mk(), B = mk();
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); if (!ok) fails++; };
const rpc = async (c, fn, args = {}) => { const { data, error } = await c.rpc(fn, args); if (error) throw new Error(`${fn}: ${error.message}`); return data; };
const today = new Date().toISOString().slice(0, 10);

const sa = await A.auth.signInWithPassword({ email: users.LEDGER_TEST_A_EMAIL, password: users.LEDGER_TEST_A_PASSWORD });
const sb = await B.auth.signInWithPassword({ email: users.LEDGER_TEST_B_EMAIL, password: users.LEDGER_TEST_B_PASSWORD });
check('both test accounts sign in', !sa.error && !sb.error, sa.error?.message ?? sb.error?.message ?? '');
if (sa.error || sb.error) process.exit(1);
const ida = sa.data.user.id, idb = sb.data.user.id;

/** push items with the right base_version (read the current version first) */
async function upsert(c, items) {
  const { data: rows } = await c.rpc('pull_changes', { p_after: 0, p_limit: 1000 });
  const ver = new Map((rows ?? []).map((r) => [`${r.collection}/${r.id}`, Number(r.version)]));
  return rpc(c, 'push_records', { p_items: items.map((it) => ({ ...it, base_version: ver.get(`${it.collection}/${it.id}`) ?? 0 })), p_device_id: 'live-check' });
}
const habit = (id, name, extra = {}) => ({ collection: 'habits', id, data: { id, name, stat: 'mind', xp: 10, cadence: { type: 'daily' }, ...extra }, deleted: false });
const hlog = (id, habitId) => ({ collection: 'habitLogs', id, data: { id, habitId, date: today, level: 'full' }, deleted: false });
const meta = (name, wake) => ({ collection: 'meta', id: 'settings', data: { id: 'settings', theme: 'dark', wakeTime: wake, name, settledThrough: today }, deleted: false });

if (setup) {
  const ra = await upsert(A, [meta('Test Dinesh', '07:00'), habit('meditate', 'Meditation', { mustDo: true }), habit('read', 'Reading'), hlog(`hl:meditate:${today}`, 'meditate'),
    { collection: 'tasks', id: 'secret-task', data: { id: 'secret-task', title: 'A private task', done: false, context: 'job', tags: [], effort: 1, stat: 'mind' }, deleted: false },
    { collection: 'journal', id: 'secret-journal', data: { id: 'secret-journal', date: today, body: 'private journal', kind: 'daily' }, deleted: false }]);
  const rb = await upsert(B, [meta('Test Keneisha', '06:50'), habit('rehab', 'Neck rehab', { mustDo: true, stat: 'body' }), habit('read', 'Read instead of Instagram'), hlog(`hl:rehab:${today}`, 'rehab'),
    { collection: 'moods', id: `mood:${today}:morning`, data: { id: `mood:${today}:morning`, date: today, slot: 'morning', mood: 4, word: 'rested' }, deleted: false }]);
  check('setup data accepted by the server', [...ra, ...rb].every((r) => r.status === 'ok'), [...ra, ...rb].filter((r) => r.status !== 'ok').map((r) => `${r.collection}/${r.id}:${r.status} ${r.reason ?? ''}`).join('; '));
}

let st = await rpc(A, 'couple_status');
if (relink && st.linked) { await rpc(A, 'unlink_couple'); st = await rpc(A, 'couple_status'); }
if (!st.linked) {
  const inv = await rpc(A, 'create_invite');
  check('A creates a 6-character invite code', /^[A-Z2-9]{6}$/.test(inv.code), inv.code);
  const own = await A.rpc('accept_invite', { p_code: inv.code });
  check('A cannot accept its own code', !!own.error, own.error?.message ?? '');
  const wrong = await rpc(B, 'accept_invite', { p_code: 'AAAAAA' });
  check('a wrong code is refused with a message', typeof wrong.error === 'string', wrong.error);
  const ok = await rpc(B, 'accept_invite', { p_code: inv.code });
  check('B accepts the code and is linked', ok.linked === true && ok.partner_id === ida, JSON.stringify(ok));
  const again = await rpc(B, 'accept_invite', { p_code: inv.code });
  check('the code works only once', typeof again.error === 'string');
}
const sA = await rpc(A, 'couple_status'), sB = await rpc(B, 'couple_status');
check('both see each other as partner', sA.linked && sB.linked && sA.partner_id === idb && sB.partner_id === ida, `${sA.partner_name} <-> ${sB.partner_name}`);

const pa = await rpc(B, 'pull_partner', { p_after: 0, p_limit: 1000 });
const cols = new Set(pa.map((r) => r.collection));
check('B sees A\'s habits, logs and settings', cols.has('habits') && cols.has('habitLogs') && cols.has('meta'), [...cols].join(','));
check('B never sees A\'s tasks or journal', !cols.has('tasks') && !cols.has('journal'));
const pb = await rpc(A, 'pull_partner', { p_after: 0, p_limit: 1000 });
check('A sees B\'s mood and must-do habit', pb.some((r) => r.collection === 'moods') && pb.some((r) => r.collection === 'habits' && r.data.mustDo === true));

const direct = await B.from('habits').select('*').eq('user_id', ida);
check('B cannot read A\'s rows directly from the table', (direct.data ?? []).length === 0, direct.error?.message ?? `${(direct.data ?? []).length} rows`);
const directCouple = await A.from('couple_items').select('*');
check('no direct access to couple tables', !!directCouple.error || (directCouple.data ?? []).length === 0);

const cheerId = `live-check-${Date.now()}`;
const pushed = await rpc(B, 'push_couple', { p_items: [{ collection: 'cheers', id: cheerId, data: { id: cheerId, from: idb, to: ida, text: 'Live check cheer', at: new Date().toISOString() }, deleted: false, base_version: 0 }], p_device_id: 'live-check' });
check('B writes a shared item', pushed[0]?.status === 'ok');
const seen = await rpc(A, 'pull_couple', { p_after: 0, p_limit: 1000 });
check('A reads the shared item', seen.some((r) => r.id === cheerId));
await rpc(B, 'push_couple', { p_items: [{ collection: 'cheers', id: cheerId, data: {}, deleted: true, base_version: pushed[0].row.version }] });

console.log(fails ? `\n${fails} check(s) FAILED` : '\nall checks passed');
process.exit(fails ? 1 : 0);
