import { useRef } from 'react';
import { Ring } from '../../components/ui';
import { haptic } from '../../lib/haptic';
import { pop } from '../../lib/motion';

type Lvl = 'none' | 'min' | 'full';
/** Ring: tap cycles none/min -> full -> none; long-press logs the minimum version. */
export function RingTap({ state, label, color, onFull, onMin, onClear }: { state: Lvl; label: string; color: string; onFull: () => void; onMin: () => void; onClear: () => void }) {
  const timer = useRef<number>();
  const fired = useRef(false);
  const box = useRef<HTMLSpanElement>(null);
  // holding sinks the ring (CSS .holding); when it bottoms out the minimum is logged with a tap of vibration and a pop
  const start = () => {
    fired.current = false; box.current?.classList.add('holding');
    timer.current = window.setTimeout(() => { fired.current = true; box.current?.classList.remove('holding'); haptic('tap'); onMin(); requestAnimationFrame(() => pop(box.current?.querySelector('.ring') ?? null, 1.15)); }, 480);
  };
  const stop = () => { window.clearTimeout(timer.current); box.current?.classList.remove('holding'); };
  return (
    <span
      className="rt" ref={box}
      onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onClickCapture={(e) => { if (fired.current) { e.stopPropagation(); fired.current = false; } }}
    >
      <Ring state={state} label={label} color={color} onClick={() => (state === 'full' ? onClear() : onFull())} />
    </span>
  );
}
