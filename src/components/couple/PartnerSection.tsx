import { useState } from 'react';
import { Button, Sheet } from '../ui';
import { toast } from '../Toast';
import { supabase } from '../../lib/supabase';
import { useCouple } from '../../couple/store';
import { usePartner } from '../../couple/hooks';
import { unlinkCouple } from '../../couple/sync';
import { Collapse } from '../motion';
import './partner-section.css';

/* Together > Couple settings: who you are linked with, since when, and unlink. Accounts are linked by the owner directly in the
   database (no invite code in the app; the invite functions stay on the server for later). */

const SHARE_LINE = "You each keep your own data. You see each other's habits, streak, XP, mood, gym, wake time and rejections; tasks, journal, books and entertainment stay private.";
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function PartnerSection() {
  const status = useCouple((s) => s.status);
  const partner = usePartner();
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  let body;
  if (status?.linked) {
    const name = partner?.name ?? status.partner_name ?? 'your partner';
    body = (
      <>
        <p className="ps-linked" data-testid="partner-linked">Linked with <strong>{name}</strong>{status.since ? <> since {fmtDate(status.since)}</> : null}.</p>
        <p className="set-note">{SHARE_LINE}</p>
        <div className="set-actions">
          <Button variant="ghost" onClick={() => { setErr(null); setUnlinkOpen(true); }}>Unlink</Button>
        </div>
        <Sheet open={unlinkOpen} onClose={() => setUnlinkOpen(false)} title={`Unlink from ${name}?`}>
          <div className="ps-sheet">
            <p>Sharing stops at once: you no longer see each other's habits, streak, mood or anything else, and the duo streak ends.</p>
            <p>The shared things you made together (cheers, rewards, notes, challenges) stay readable to both of you as an archive. Your own data is not touched.</p>
            <Collapse open={!!err}><p className="ps-err" role="alert">{err}</p></Collapse>
            <div className="set-actions">
              <Button disabled={busy} onClick={async () => {
                setBusy(true); setErr(null);
                try { await unlinkCouple(); setUnlinkOpen(false); toast(`Unlinked from ${name}`); } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
              }}>{busy ? 'Unlinking…' : 'Unlink'}</Button>
              <Button variant="ghost" onClick={() => setUnlinkOpen(false)}>Keep linked</Button>
            </div>
          </div>
        </Sheet>
      </>
    );
  } else if (!supabase) {
    body = (
      <>
        <p className="set-note ps-first">{SHARE_LINE}</p>
        <p className="ps-cloud" data-testid="partner-needs-cloud">Linking needs the cloud account. This copy of Ledger runs only on this device, so there is nobody to link with.</p>
      </>
    );
  } else {
    body = (
      <>
        {status?.archive && <p className="ps-archive" data-testid="partner-archive">Your link ended{status.ended_at ? ` on ${fmtDate(status.ended_at)}` : ''}. What you shared stays readable here as an archive.</p>}
        <p className="set-note ps-first">{SHARE_LINE}</p>
        <p className="set-note" data-testid="partner-not-linked">You are not linked with a partner yet. Linking is set up for you directly; there is no code to enter.</p>
      </>
    );
  }

  return (
    <section className="card set-card ps" aria-labelledby="ps-h">
      <div className="set-head"><h2 className="display set-h" id="ps-h">Couple settings</h2></div>
      {body}
    </section>
  );
}
