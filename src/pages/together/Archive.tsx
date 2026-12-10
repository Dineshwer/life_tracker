import type { Challenge, DateIdea, GratitudeNote, Quest, Review, RewardItem, SharedTask } from '../../couple/items';
import { useItems } from '../../couple/hooks';
import type { CoupleStatus } from '../../couple/store';
import { SectionHeader } from '../../components/ui';
import { first, shortDate } from './util';

/** The couple ended: their shared history stays readable here, but nothing can be changed. */
export default function Archive({ status, owner }: { status: CoupleStatus; owner: string | null }) {
  const rewards = useItems<RewardItem>('rewards').filter((r) => r.data.claimedAt).sort((a, b) => (b.data.claimedAt ?? '').localeCompare(a.data.claimedAt ?? ''));
  const notes = useItems<GratitudeNote>('gratitude').sort((a, b) => b.data.date.localeCompare(a.data.date));
  const challenges = useItems<Challenge>('challenges').sort((a, b) => b.data.start.localeCompare(a.data.start));
  const dates = useItems<DateIdea>('jar').filter((i) => i.data.doneAt);
  const quests = useItems<Quest>('quests').filter((q) => q.data.done);
  const reviews = useItems<Review>('reviews').sort((a, b) => b.data.week.localeCompare(a.data.week));
  const tasks = useItems<SharedTask>('tasks').filter((t) => t.data.done);
  const pn = first(status.partner_name ?? 'your partner');
  const who = (id: string) => (id === owner ? 'You' : pn);
  const empty = !rewards.length && !notes.length && !challenges.length && !dates.length && !quests.length && !reviews.length && !tasks.length;
  return (
    <div className="tg-archive" data-testid="archive">
      <section className="card tg-hero tg-hero-quiet">
        <span className="label">Archive</span>
        <p className="display tg-lede">You and {status.partner_name ?? 'your partner'} are no longer linked.</p>
        <p className="tg-note">This is your shared history{status.since ? ` from ${shortDate(status.since.slice(0, 10))}` : ''}{status.ended_at ? ` to ${shortDate(status.ended_at.slice(0, 10))}` : ''}. It is read-only: nothing here can be changed, and nothing new is shared.</p>
      </section>
      {empty && <p className="tg-empty">Nothing was saved together.</p>}
      {rewards.length > 0 && <><SectionHeader label="Rewards claimed" right={rewards.length} /><ul className="card tg-plain tg-arch-list">{rewards.map((r) => <li key={r.id}>{r.data.title}<span>{shortDate(r.data.claimedAt!.slice(0, 10))}</span></li>)}</ul></>}
      {notes.length > 0 && <><SectionHeader label="Gratitude notes" right={notes.length} /><ul className="card tg-plain tg-arch-list">{notes.slice(0, 30).map((n) => <li key={n.id}>{n.data.text}<span>{who(n.data.from)}, {shortDate(n.data.date)}</span></li>)}</ul></>}
      {challenges.length > 0 && <><SectionHeader label="Challenges" right={challenges.length} /><ul className="card tg-plain tg-arch-list">{challenges.map((c) => <li key={c.id}>{c.data.title}<span>{c.data.days} days from {shortDate(c.data.start)}</span></li>)}</ul></>}
      {dates.length > 0 && <><SectionHeader label="Dates from the jar" right={dates.length} /><ul className="card tg-plain tg-arch-list">{dates.map((d) => <li key={d.id}>{d.data.text}</li>)}</ul></>}
      {quests.length > 0 && <><SectionHeader label="Quests done" right={quests.length} /><ul className="card tg-plain tg-arch-list">{quests.map((q) => <li key={q.id}>{q.data.title}<span>by {who(q.data.for)}</span></li>)}</ul></>}
      {reviews.length > 0 && <><SectionHeader label="Weekly reviews" right={reviews.length} /><ul className="card tg-plain tg-arch-list">{reviews.slice(0, 20).map((r) => <li key={r.id}>{r.data.win || r.data.fix}<span>{who(r.data.user)}, week of {shortDate(r.data.week)}</span></li>)}</ul></>}
      {tasks.length > 0 && <><SectionHeader label="Tasks done together" right={tasks.length} /><ul className="card tg-plain tg-arch-list">{tasks.slice(0, 30).map((t) => <li key={t.id}>{t.data.title}</li>)}</ul></>}
    </div>
  );
}
