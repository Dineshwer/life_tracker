import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { DUR, useAfterFirstFrame } from '../lib/motion';
import { Link } from 'react-router-dom';
import { useStore } from '../store';
import { Bar, Sheet } from './ui';
import { SkinEmblem } from './emblems';
import { BALANCE_BONUS, STATS, STAT_LABEL, balancedDays, levelFromXP, overallInfo, xpToReach } from '../lib/xp';
import { titleFor } from '../lib/titles';
import { today } from '../lib/dates';
import { BODY_UNLOCKS, DISC_TIERS, DISC_UNLOCKS, MIND_TIERS, MIND_UNLOCKS, SKILL_TIERS, SKILL_UNLOCKS, tierOf } from './avatar/tiers';
import type { Stat } from '../types';
import './stats-sheet.css';

const Avatar3D = lazy(() => import('./avatar/Avatar3D'));
const BODY_STEPS = [3, 6, 10];
const lower = (s: string) => s.replace(/^./, (c) => c.toLowerCase());

/** The next thing this stat unlocks on the character, or null when everything is unlocked. */
export function nextStatUnlock(stat: Stat, lv: number): string | null {
  if (stat === 'body') { const n = BODY_STEPS.find((t) => t > lv); return n ? `Level ${n}: ${lower(BODY_UNLOCKS(n))}` : null; }
  const [tiers, texts] = stat === 'mind' ? [MIND_TIERS, MIND_UNLOCKS] : stat === 'skill' ? [SKILL_TIERS, SKILL_UNLOCKS] : [DISC_TIERS, DISC_UNLOCKS];
  const k = tierOf(lv, tiers);
  return k < tiers.length ? `Level ${tiers[k]}: ${lower(texts[k + 1])}` : null;
}

const fmt = (n: number) => Math.round(n).toLocaleString();

/** Tap the Today emblem: the 3D character, then the overall level (with balance and the balanced-day bonus) and every stat in detail. */
export default function StatsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Sheet open={open} onClose={onClose} title="Your stats">{open && <Body onClose={onClose} />}</Sheet>;
}

function Body({ onClose }: { onClose: () => void }) {
  const xp = useStore((s) => s.xp);
  const habits = useStore((s) => s.habits);
  const d = today();
  const o = useMemo(() => overallInfo(xp), [xp]);
  const todayEv = useMemo(() => xp.filter((e) => e.date === d), [xp, d]);
  const balancedToday = useMemo(() => balancedDays(todayEv).length > 0, [todayEv]);
  const [, title] = titleFor(o.level);
  const toNext = Math.max(0, Math.ceil(o.need - o.into));
  // the bars fill from empty once the sheet is up, and the 3D character loads after the slide (not during it)
  const drawn = useAfterFirstFrame();
  const [avatar, setAvatar] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setAvatar(true), DUR.slow); return () => window.clearTimeout(t); }, []);
  const fill = (p: number) => (drawn ? p : 0);

  return (
    <div className="ss">
      <div className="ss-avatar">
        {avatar ? <Suspense fallback={<SkinEmblem className="ss-emblem" />}><div className="ss-3d-in"><Avatar3D className="ss-3d" /></div></Suspense> : <SkinEmblem className="ss-emblem" />}
      </div>

      <section className="ss-overall" aria-label="Overall level">
        <div className="ss-row">
          <div><div className="label">Overall · {title}</div><div className="display ss-lv">Level {o.level}</div></div>
          <div className="ss-num"><span className="display">{fmt(o.into)}</span> / {fmt(o.need)} XP</div>
        </div>
        <Bar pct={fill(o.pct)} height={6} />
        <p className="ss-sub"><strong>{fmt(toNext)} XP</strong> to Level {o.level + 1}</p>

        <div className="ss-balance">
          <div className="ss-row"><span className="label">Balance</span><span className="display ss-bal-n">{Math.round(o.balance * 100)}%</span></div>
          <Bar pct={fill(o.balance)} height={4} color="var(--accent-2)" />
          {o.lagging && <p className="ss-note" data-testid="ss-lagging"><i className="ss-dot" style={{ ['--c' as string]: `var(--${o.weakest})` }} />{STAT_LABEL[o.weakest]} is lagging. Raise it to speed up your overall level.</p>}
          {o.capped.length > 0 && <p className="ss-note">{o.capped.map((s) => STAT_LABEL[s]).join(' and ')} XP above {fmt(o.capLine)} counts half toward the overall level until {STAT_LABEL[o.weakest]} catches up.</p>}
          <p className="ss-note">Balanced days: <strong>{o.bonusDays}</strong> (+{BALANCE_BONUS} XP each, for XP in all four stats in one day). {balancedToday ? 'Today counts.' : 'Not yet today.'}</p>
        </div>
      </section>

      <ul className="ss-stats">
        {STATS.map((s) => {
          const li = levelFromXP(o.stats[s]);
          const gain = todayEv.filter((e) => e.stat === s && e.amount > 0).reduce((a, e) => a + e.amount, 0);
          const loss = todayEv.filter((e) => e.stat === s && e.amount < 0).reduce((a, e) => a + e.amount, 0);
          const feeds = habits.filter((h) => !h.archived && h.stat === s).map((h) => h.name.replace(/\s*\(.*\)$/, ''));
          const next = nextStatUnlock(s, li.level);
          return (
            <li key={s} className="ss-stat" style={{ ['--c' as string]: `var(--${s})` }} data-testid={`ss-stat-${s}`}>
              <div className="ss-row">
                <span className="label ss-name"><i className="ss-dot" />{STAT_LABEL[s]}{o.lagging && s === o.weakest ? <em className="ss-tag">lagging</em> : null}</span>
                <span className="display ss-slv">Lv {li.level}</span>
              </div>
              <Bar pct={fill(li.pct)} height={4} color={`var(--${s})`} />
              <div className="ss-meta">
                <span>{fmt(li.into)} / {fmt(li.need)} XP · <strong>{fmt(li.need - li.into)}</strong> to Lv {li.level + 1}</span>
                <span>Today {gain > 0 ? `+${gain}` : '0'}{loss < 0 ? ` · ${loss} missed` : ''}</span>
              </div>
              {next && <p className="ss-line"><span className="label">Next unlock</span> {next} ({fmt(xpToReach(Number(next.match(/\d+/)![0])) - o.stats[s])} XP away)</p>}
              {feeds.length > 0 && <p className="ss-line"><span className="label">Fed by</span> {feeds.join(', ')}</p>}
            </li>
          );
        })}
      </ul>

      <p className="ss-foot">Total XP earned: {fmt(STATS.reduce((a, s) => a + o.stats[s], 0))}. <Link to="/character" onClick={onClose} className="ss-link">Full character →</Link></p>
    </div>
  );
}
