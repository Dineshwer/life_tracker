import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useStore } from '../../store';
import { MOOD_WORDS, SLOTS, slotFor } from '../../couple/rules';
import type { ISODate, Mood, MoodSlot } from '../../types';
import './couple.css';
import { MoodIcon } from '../../components/MoodIcon';
import { Collapse, useThumb } from '../../components/motion';
import { pop } from '../../lib/motion';

/* Mood check-in: four slots a day. The current slot is preselected and marked "now"; tap a level to log it, tap it again to clear.
   An optional one-word note is saved with the level. */

const LEVELS = [1, 2, 3, 4, 5] as const;
const SLOT_LABEL: Record<MoodSlot, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', night: 'Night' };
/** five tonal steps of the theme accent (like the heatmap), so the scale reads the same in every skin */
const LEVEL_C: Record<number, string> = Object.fromEntries([1, 2, 3, 4, 5].map((l) => [l, `color-mix(in srgb, var(--accent) ${l * 20}%, var(--faint))`]));
const oneWord = (s: string) => s.trim().split(/\s+/)[0]?.slice(0, 24) ?? '';

export function MoodCheckIn({ date, hour, style, compact = false }: { date: ISODate; hour: number; style?: CSSProperties; compact?: boolean }) {
  const [open, setOpen] = useState(!compact);
  const moods = useStore((s) => s.moods);
  const logMood = useStore((s) => s.logMood);
  const now = slotFor(hour) as MoodSlot;
  const [slot, setSlot] = useState<MoodSlot>(now);
  useEffect(() => { setSlot(now); }, [now]);
  const of = (sl: MoodSlot): Mood | undefined => moods.find((m) => m.date === date && m.slot === sl);
  const cur = of(slot);
  const [word, setWord] = useState(cur?.word ?? '');
  useEffect(() => { setWord(cur?.word ?? ''); }, [cur?.word, slot]);

  const slotsRef = useRef<HTMLDivElement>(null);
  useThumb(slotsRef, open ? SLOTS.indexOf(slot) : -1);
  const pick = (lv: Mood['mood'], el?: HTMLElement) => {
    if (cur?.mood !== lv) requestAnimationFrame(() => pop(el?.querySelector('.mood-ic') ?? null, 1.18));
    if (cur?.mood === lv) { logMood(date, slot, null); setWord(''); return; }
    logMood(date, slot, lv, oneWord(word) || undefined);
  };
  const saveWord = () => { if (cur && oneWord(word) !== (cur.word ?? '')) logMood(date, slot, cur.mood, oneWord(word) || undefined); };

  const levels = (
    <div className="mood-levels" role="group" aria-label={`How do you feel this ${slot}?`}>
      {LEVELS.map((lv) => (
        <button key={lv} type="button" className={`mood-lv${cur?.mood === lv ? ' on' : ''}`} aria-pressed={cur?.mood === lv} onClick={(e) => pick(lv, e.currentTarget)}
          style={{ ['--c' as string]: LEVEL_C[lv] }}>
          <span className="mood-ic"><MoodIcon level={lv} /></span>
          <span>{MOOD_WORDS[lv]}</span>
        </button>
      ))}
    </div>
  );
  // one card: the compact header and the full view open and close into each other (no height jump)
  return (
    <section className="card mood enter" style={style} data-testid="mood-checkin" aria-label="Mood check-in">
      <Collapse open={!open}>
        <div className="mood-compact-h">
          <span className="label">How are you this {slot}?</span>
          <button type="button" className="mood-more" onClick={() => setOpen(true)}>All check-ins</button>
        </div>
      </Collapse>
      <Collapse open={open}>
        <div className="mood-slots" role="tablist" aria-label="Time of day" ref={slotsRef}>
          <span className="mo-thumb mood-thumb" aria-hidden />
          {SLOTS.map((sl) => {
            const m = of(sl);
            return (
              <button key={sl} type="button" role="tab" aria-selected={slot === sl} data-thumb className={`mood-slot${slot === sl ? ' on' : ''}${sl === now ? ' now' : ''}`}
                onClick={() => setSlot(sl)} data-slot={sl} style={m ? { ['--c' as string]: LEVEL_C[m.mood] } : undefined}>
                <span className="mood-slot-n">{SLOT_LABEL[sl]}{sl === now ? <span className="mood-now"> · now</span> : null}</span>
                <span className={`mood-slot-v${m ? ' set' : ''}`}>{m ? <><span className="mood-ic-s"><MoodIcon level={m.mood} size={16} /></span>{MOOD_WORDS[m.mood]}{m.word ? `, ${m.word}` : ''}</> : 'Not logged'}</span>
              </button>
            );
          })}
        </div>
      </Collapse>
      {levels}
      <Collapse open={open}>
        <form className="mood-word" onSubmit={(e) => { e.preventDefault(); saveWord(); (document.activeElement as HTMLElement | null)?.blur(); }}>
          <label className={`field${cur ? '' : ' is-off'}`}><span className="label">One word (optional)</span>
            <input value={word} maxLength={24} onChange={(e) => setWord(e.target.value.replace(/\s/g, ''))} onBlur={saveWord} placeholder={cur ? 'rested, wired, calm…' : 'Pick a level first'} enterKeyHint="done" />
          </label>
        </form>
      </Collapse>
    </section>
  );
}
