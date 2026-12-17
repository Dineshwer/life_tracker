import type { RescueItem } from '../../couple/items';
import { useItems } from '../../couple/hooks';
import { Button } from '../../components/ui';
import { toast } from '../../components/Toast';
import { first, type Ctx } from './util';
import { rescueState } from './stats';
import { Collapse } from '../../components/motion';

/** "Carry their yesterday": shown only when the partner missed yesterday and I still have this month's rescue. */
export default function Rescue({ c }: { c: Ctx }) {
  const rescues = useItems<RescueItem>('rescues');
  const pn = first(c.partnerName);
  const r = rescueState(c.d.partner, c.meId, c.d.since, c.t, rescues);
  const carry = () => {
    const item: RescueItem = { date: r.date, for: c.partnerId, by: c.meId };
    const id = `${r.date}:${c.partnerId}`;
    c.put('rescues', id, item);
    toast(`You carried ${pn}'s yesterday. The streak holds.`, { undo: () => c.del('rescues', id) });
  };
  // after "Carry" the card folds away (Collapse keeps it on screen while it closes) instead of vanishing and making everything jump
  return (
    <Collapse open={r.show} style={{ order: 5 }}>
    <section className="card tg-rescue enter" style={{ ['--i' as string]: 1 }} data-testid="rescue" aria-label="Rescue a streak">
      <div>
        <span className="label">Rescue a streak</span>
        <p className="tg-rescue-t"><b>{pn} missed yesterday.</b> Carry it for them, once a month, and it will not break your duo streak or use their freeze.</p>
      </div>
      <Button onClick={carry}>Carry {pn}'s yesterday</Button>
    </section>
    </Collapse>
  );
}
