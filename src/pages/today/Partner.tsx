import { useMemo, useState, type CSSProperties } from 'react';
import { Num, Swap } from '../../components/motion';
import { DUR, reduceMotion, useAfterFirstFrame } from '../../lib/motion';
import { Link } from 'react-router-dom';
import { Button, Sheet } from '../../components/ui';
import { toast } from '../../components/Toast';
import { fmtTime } from '../../lib/dates';
import type { ISODate } from '../../types';
import { useCouple } from '../../couple/store';
import { useDuo, useItems, usePartner } from '../../couple/hooks';
import { MOOD_WORDS, SLOTS, dayResult } from '../../couple/rules';
import type { Cheer } from '../../couple/items';
import './couple.css';

/* Couple bits on Today: the partner card (their day, the duo streak, mood, wake time, what they ticked, a cheer button)
   and the banner for cheers they sent me. Both render nothing unless linked. */

const CHEER_LINES = ['Keep going', 'Proud of you', "You've got this", 'Missing you'];
const MAX_CHIPS = 6;
const KIND_LABEL = { none: 'Not yet', good: 'Good day', amazing: 'Amazing day' } as const;
/** "Neck and upper-back rehab (12 min)" -> "Neck and upper-back rehab" */
const shortName = (n: string) => n.replace(/\s*\(.*?\)\s*/g, ' ').trim() || n;
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function PartnerCard({ date, style }: { date: ISODate; style?: CSSProperties }) {
  const partner = usePartner();
  const raw = useCouple((s) => s.partner);
  const owner = useCouple((s) => s.owner);
  const put = useCouple((s) => s.put);
  const duo = useDuo();
  const [cheerOpen, setCheerOpen] = useState(false);
  const drawn = useAfterFirstFrame();

  const day = useMemo(() => (partner ? dayResult(partner.habits, partner.habitLogs, date) : null), [partner, date]);
  const ticked = useMemo(() => {
    if (!partner) return [];
    const ids = new Set(partner.habitLogs.filter((l) => l.date === date).map((l) => l.habitId));
    return partner.habits.filter((h) => ids.has(h.id)).map((h) => ({ id: h.id, name: shortName(h.name), stat: h.stat }));
  }, [partner, date]);
  const mood = useMemo(() => {
    const today = raw.moods.filter((m) => m.date === date);
    return today.sort((a, b) => (a.at && b.at ? b.at.localeCompare(a.at) : SLOTS.indexOf(b.slot) - SLOTS.indexOf(a.slot)))[0];
  }, [raw.moods, date]);
  const wake = raw.wake.find((w) => w.date === date);

  if (!partner || !day) return null;
  const R = 26, C = 2 * Math.PI * R;
  const pct = day.due ? day.done / day.due : 0;
  const streak = duo?.duo.streak ?? 0;

  const send = (text: string) => {
    const t = text.trim(); if (!t) return;
    put('cheers', newId(), { from: owner ?? 'me', to: partner.id, text: t.slice(0, 140), at: new Date().toISOString() });
    setCheerOpen(false);
    toast('Cheer sent');
  };

  return (
    <section className="card pc enter" style={style} aria-label={`${partner.name} today`} data-testid="partner-card">
      <div className="pc-top">
        <div className="pc-who">
          <span className="label">Your partner</span>
          <h2 className="display pc-name">{partner.name}</h2>
        </div>
        <Swap k={day.kind} as="span" className={`pc-badge pc-${day.kind}`}><span data-testid="partner-badge">{KIND_LABEL[day.kind]}</span></Swap>
      </div>

      <div className="pc-row">
        <div className="pc-ring" role="img" aria-label={`${day.done} of ${day.due} habits done`} data-testid="partner-ring">
          <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
            <circle cx="32" cy="32" r={R} className="pc-track" />
            <circle cx="32" cy="32" r={R} className="pc-fill" strokeDasharray={C} strokeDashoffset={drawn ? C * (1 - pct) : C} transform="rotate(-90 32 32)" />
          </svg>
          <span className="display pc-n"><Num value={day.done} /><small>/{day.due}</small></span>
        </div>
        <Link to="/together" className="pc-streak" aria-label={`Duo streak ${streak} days. Open Together`} data-testid="duo-streak">
          <span className="display pc-streak-n"><Num value={streak} /></span>
          <span className="pc-streak-l">day duo streak</span>
        </Link>
        <dl className="pc-facts">
          <div><dt className="label">Mood</dt><dd>{mood ? <>{MOOD_WORDS[mood.mood]}{mood.word ? <span className="pc-word">, {mood.word}</span> : null}</> : <span className="pc-dim">Not shared</span>}</dd></div>
          <div><dt className="label">Up at</dt><dd>{wake ? fmtTime(wake.time) : <span className="pc-dim">Not yet</span>}</dd></div>
        </dl>
      </div>

      {ticked.length > 0 ? (
        <ul className="pc-chips" aria-label="Habits they ticked today">
          {ticked.slice(0, MAX_CHIPS).map((h) => <li key={h.id} style={{ ['--c' as string]: `var(--${h.stat})` }}><i className="sdot" />{h.name}</li>)}
          {ticked.length > MAX_CHIPS && <li className="pc-more">+{ticked.length - MAX_CHIPS}</li>}
        </ul>
      ) : <p className="pc-empty">Nothing ticked yet today.</p>}

      <div className="pc-actions">
        <Button variant="ghost" onClick={() => setCheerOpen(true)}>Cheer {partner.name}</Button>
      </div>
      <CheerSheet open={cheerOpen} onClose={() => setCheerOpen(false)} name={partner.name} onSend={send} />
    </section>
  );
}

export function CheerSheet({ open, onClose, name, onSend }: { open: boolean; onClose: () => void; name: string; onSend: (t: string) => void }) {
  const [custom, setCustom] = useState('');
  return (
    <Sheet open={open} onClose={() => { setCustom(''); onClose(); }} title={`Cheer ${name}`}>
      <div className="cheer-sheet">
        <div className="cheer-quick">
          {CHEER_LINES.map((l) => <button type="button" key={l} className="cheer-line" onClick={() => { setCustom(''); onSend(l); }}>{l}</button>)}
        </div>
        <form className="cheer-custom" onSubmit={(e) => { e.preventDefault(); if (custom.trim()) { onSend(custom); setCustom(''); } }}>
          <label className="field"><span className="label">Or write your own</span>
            <input value={custom} maxLength={140} onChange={(e) => setCustom(e.target.value)} placeholder="A few words" />
          </label>
          <Button type="submit" disabled={!custom.trim()}>Send</Button>
        </form>
      </div>
    </Sheet>
  );
}

/** Cheers my partner sent that I have not dismissed yet. */
export function CheersBanner() {
  const partner = usePartner();
  const owner = useCouple((s) => s.owner);
  const put = useCouple((s) => s.put);
  const cheers = useItems<Cheer>('cheers');
  const unseen = useMemo(() => cheers.filter((c) => c.data.to === owner && !c.data.seenAt).sort((a, b) => (a.data.at ?? '').localeCompare(b.data.at ?? '')), [cheers, owner]);
  const [leaving, setLeaving] = useState<Set<string>>(new Set());
  if (!partner || !unseen.length) return null;
  // a dismissed cheer slides away and gives its space back first, so the cards below glide up instead of jumping
  const dismiss = (c: (typeof unseen)[number]) => {
    const save = () => put('cheers', c.id, { ...c.data, seenAt: new Date().toISOString() });
    if (reduceMotion()) { save(); return; }
    setLeaving((s) => new Set(s).add(c.id));
    window.setTimeout(save, DUR.mid);
  };
  return (
    <div className="cheers" aria-live="polite">
      {unseen.map((c) => (
        <div className={`t-banner-wrap${leaving.has(c.id) ? ' gone' : ''}`} key={c.id}><div>
        <div className="t-banner cheer-banner" data-testid="cheer-banner">
          <span className="t-banner-txt"><span className="label">Cheer</span><span><strong>{partner.name}:</strong> {c.data.text}</span></span>
          <button type="button" className="t-banner-x" aria-label={`Dismiss the cheer from ${partner.name}`}
            onClick={() => dismiss(c)}>Dismiss</button>
        </div>
        </div></div>
      ))}
    </div>
  );
}

/** From 9 pm, a gentle reminder when nothing was logged today. */
export function EveningNudge({ show }: { show: boolean }) {
  const partner = usePartner();
  if (!show) return null;
  return (
    <div className="t-banner nudge" role="status" data-testid="nudge">
      <span className="t-banner-txt"><span className="label">It's getting late</span>
        <span>You haven't logged anything today.{partner ? ` ${partner.name} is counting on the duo streak.` : ''}</span></span>
      <a className="t-banner-x" href="#habits-due" onClick={(e) => { e.preventDefault(); document.getElementById('habits-due')?.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }); }}>Log one</a>
    </div>
  );
}

/** Today, once linked: one row of four tiles (duo streak, partner's day, this week's duel, next reward) and a cheer button.
    Every tile opens Together, where everything else lives. */
export function CoupleTiles({ date, style }: { date: ISODate; style?: CSSProperties }) {
  const partner = usePartner();
  const raw = useCouple((s) => s.partner);
  const owner = useCouple((s) => s.owner);
  const put = useCouple((s) => s.put);
  const duo = useDuo();
  const rewards = useItems<{ title: string; at: number; claimedAt?: string }>('rewards');
  const [cheerOpen, setCheerOpen] = useState(false);
  const day = useMemo(() => (partner ? dayResult(partner.habits, partner.habitLogs, date) : null), [partner, date]);
  const mood = useMemo(() => raw.moods.filter((m) => m.date === date).sort((a, b) => SLOTS.indexOf(b.slot) - SLOTS.indexOf(a.slot))[0], [raw.moods, date]);
  if (!partner || !day || !duo) return null;
  const me = duo.duo.today?.me ?? 'none';
  const next = rewards.filter((r) => !r.data.claimedAt).sort((a, b) => a.data.at - b.data.at).find((r) => r.data.at > duo.duo.points);
  const unit = duo.duel.unit;
  const send = (text: string) => {
    const t = text.trim(); if (!t) return;
    put('cheers', newId(), { from: owner ?? 'me', to: partner.id, text: t.slice(0, 140), at: new Date().toISOString() });
    setCheerOpen(false); toast('Cheer sent');
  };
  const pct = day.due ? Math.round((day.done / day.due) * 100) : 0;
  return (
    <section className="ct enter" style={style} aria-label="You and your partner" data-testid="couple-tiles">
      <div className="ct-grid">
        <Link to="/together" className="card ct-tile" data-testid="duo-streak">
          <span className="label">Duo streak</span>
          <span className="display ct-big"><Num value={duo.duo.streak} /><small> days</small></span>
          <span className="ct-sub">You: {KIND_LABEL[me].toLowerCase()} · {partner.name}: {KIND_LABEL[day.kind].toLowerCase()}</span>
        </Link>
        <Link to="/together" className="card ct-tile" data-testid="partner-day">
          <span className="label">{partner.name} today</span>
          <span className="display ct-big"><Num value={day.done} /><small>/{day.due}</small></span>
          <span className="ct-sub">{pct}% done{mood ? ` · feeling ${MOOD_WORDS[mood.mood].toLowerCase()}` : ''}</span>
        </Link>
        <Link to="/together" className="card ct-tile" data-testid="duel-tile">
          <span className="label">This week</span>
          <span className="display ct-big">{duo.duel.me}<small> – {duo.duel.partner}</small></span>
          <span className="ct-sub">{duo.duel.leader === 'tie' ? 'Level' : duo.duel.leader === 'me' ? 'You lead' : `${partner.name} leads`} · {unit}</span>
        </Link>
        <Link to="/together" className="card ct-tile" data-testid="reward-tile">
          <span className="label">Next reward</span>
          <span className="ct-title">{next ? next.data.title : 'All unlocked'}</span>
          <span className="ct-sub">{next ? `${Math.max(0, Math.ceil((next.data.at - duo.duo.points) * 2) / 2)} points to go` : 'Add more in Together'}</span>
        </Link>
      </div>
      <div className="ct-actions">
        <Button variant="ghost" onClick={() => setCheerOpen(true)}>Cheer {partner.name}</Button>
      </div>
      <CheerSheet open={cheerOpen} onClose={() => setCheerOpen(false)} name={partner.name} onSend={send} />
    </section>
  );
}
