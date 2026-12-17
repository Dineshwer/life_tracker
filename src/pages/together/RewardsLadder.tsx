import { useRef, useState } from 'react';
import type { RewardItem } from '../../couple/items';
import { useItems } from '../../couple/hooks';
import { Bar, Button, Field, Sheet } from '../../components/ui';
import { IconCheck, IconPlus } from '../../components/icons';
import { toast } from '../../components/Toast';
import { Section } from './common';
import { first, fmtPts, newId, type Ctx } from './util';
import { rewardState, type Row } from './stats';
import { Num, Swap } from '../../components/motion';
import { pop, useFlip, useListPresence } from '../../lib/motion';
import { haptic } from '../../lib/haptic';

function RewardForm({ c, r, onClose }: { c: Ctx; r: Row<RewardItem> | null; onClose: () => void }) {
  const [title, setTitle] = useState(r?.data.title ?? '');
  const [at, setAt] = useState(String(r?.data.at ?? ''));
  const n = Number(at);
  const valid = !!title.trim() && Number.isFinite(n) && n > 0 && n <= 10000;
  const save = () => {
    if (!valid) return;
    const id = r?.id ?? newId('reward');
    // a reward moved above the current points is locked again (its unlock is forgotten)
    const data: RewardItem = { ...(r?.data ?? {}), title: title.trim(), at: Math.round(n * 2) / 2 };
    if (data.unlockedAt && !data.claimedAt && c.d.duo.points < data.at) delete data.unlockedAt;
    c.put('rewards', id, data);
    toast(r ? 'Reward saved' : `Added: ${data.title}`);
    onClose();
  };
  const remove = () => {
    if (!r) return;
    const keep = r.data;
    c.del('rewards', r.id);
    toast(`Removed: ${keep.title}`, { undo: () => c.put('rewards', r.id, keep) });
    onClose();
  };
  return (
    <form className="tg-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Field label="Reward"><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Something you both want" maxLength={80} autoFocus={!r} /></Field>
      <Field label="Streak points needed"><input type="number" inputMode="decimal" min={0.5} max={10000} step={0.5} value={at} onChange={(e) => setAt(e.target.value)} placeholder="14" /></Field>
      <p className="tg-note">A day you are both good earns 1 point, both amazing 1.5. Points reset when the streak breaks.</p>
      <div className="tg-form-actions">
        {r ? <Button type="button" variant="ghost" onClick={remove}>Remove</Button> : <span />}
        <Button type="submit" disabled={!valid}>Save</Button>
      </div>
    </form>
  );
}

export default function RewardsLadder({ c }: { c: Ctx }) {
  const rewards = useItems<RewardItem>('rewards');
  const points = c.d.duo.points;
  const [edit, setEdit] = useState<Row<RewardItem> | null | undefined>(undefined);
  const lastClaim = useRef(0);
  const sorted = [...rewards].sort((a, b) => a.data.at - b.data.at || a.data.title.localeCompare(b.data.title));
  const next = sorted.find((r) => rewardState(r.data, points) === 'locked');
  const ready = sorted.filter((r) => rewardState(r.data, points) === 'unlocked').length;
  // rungs glide to their new place when the ladder is reordered; a removed rung fades out first
  const shown = useListPresence(sorted, (x) => x.id);
  const listRef = useRef<HTMLOListElement>(null);
  useFlip(listRef, shown.map((x) => x.key + (x.exiting ? '-' : '')).join());
  const claim = (r: Row<RewardItem>) => {
    const now = Date.now(); if (now - lastClaim.current < 700) return; lastClaim.current = now;
    c.put('rewards', r.id, { ...r.data, unlockedAt: r.data.unlockedAt ?? new Date().toISOString(), claimedAt: new Date().toISOString(), claimedBy: c.meId });
    haptic('done');
    requestAnimationFrame(() => pop(listRef.current?.querySelector(`[data-flip="${CSS.escape(r.id)}"] .tg-rung-at`) ?? null, 1.2));
    toast(`Claimed: ${r.data.title}. Enjoy it together.`);
  };
  return (
    <Section id="rewards" title="Rewards ladder" order={10} meta={ready ? `${ready} ready` : `${fmtPts(points)} pts`}>
      <div className="card tg-ladder">
        <p className="tg-ladder-lede">
          {next ? <><span className="display tg-num"><Num value={Math.max(0, next.data.at - points) * 2} format={(n) => fmtPts(n / 2)} /></span> {next.data.at - points === 1 ? 'point' : 'points'} to <Swap as="span" k={next.id}><em>{next.data.title}</em></Swap></> : sorted.length ? 'Every rung is reached. Add a bigger one.' : 'No rewards yet. Add something to chase together.'}
        </p>
        <ol className="tg-rungs" ref={listRef}>
          {shown.map(({ item: r, exiting }) => {
            const st = rewardState(r.data, points);
            const pct = Math.min(1, points / r.data.at);
            return (
              <li key={r.id} className={`tg-rung tg-rung-${st}${exiting ? ' flip-exit' : ''}`} data-flip={r.id} data-testid={exiting ? undefined : 'reward'} aria-hidden={exiting || undefined}>
                <span className="tg-rung-at" aria-label={`${fmtPts(r.data.at)} points`}><Swap as="span" k={st === 'claimed' ? 'c' : 'n'} className="tg-rung-at-in">{st === 'claimed' ? <IconCheck size={14} /> : fmtPts(r.data.at)}</Swap></span>
                <div className="tg-rung-main">
                  <button type="button" className="tg-rung-title" onClick={() => setEdit(r)} aria-label={`Edit reward ${r.data.title}`}>{r.data.title}</button>
                  {r.id === next?.id && <Bar pct={pct} color="var(--accent-2)" height={3} />}
                  <span className="tg-rung-sub">
                    {st === 'locked' ? `${fmtPts(r.data.at - points)} to go` : st === 'unlocked' ? 'Unlocked' : `Claimed${r.data.claimedBy ? (r.data.claimedBy === c.meId ? ' by you' : ` by ${first(c.partnerName)}`) : ''}`}
                  </span>
                </div>
                {st === 'unlocked' && <Button className="tg-claim" onClick={() => claim(r)}>Claim</Button>}
              </li>
            );
          })}
        </ol>
        <Button variant="ghost" className="tg-add" onClick={() => setEdit(null)}><IconPlus size={14} /> Add a reward</Button>
      </div>
      <Sheet open={edit !== undefined} onClose={() => setEdit(undefined)} title={edit ? 'Edit reward' : 'New reward'}>
        {edit !== undefined && <RewardForm key={edit?.id ?? 'new'} c={c} r={edit} onClose={() => setEdit(undefined)} />}
      </Sheet>
    </Section>
  );
}
