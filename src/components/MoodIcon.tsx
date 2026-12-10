import type { ReactNode } from 'react';
import { useStore } from '../store';

/* Mood icons, drawn in the app's line-icon style (1.6 px stroke, currentColor), in two sets:
   faces (frown to big smile) and weather (storm to full sun). Each person picks a set in Settings (synced kv 'ledger-mood-icons'). */

export type MoodStyle = 'faces' | 'weather';
export const MOOD_STYLE_KEY = 'ledger-mood-icons';
export function useMoodStyle(): MoodStyle {
  return useStore((s) => (s.kv.find((k) => k.id === MOOD_STYLE_KEY)?.value === 'weather' ? 'weather' : 'faces'));
}
export const setMoodStyle = (v: MoodStyle) => useStore.getState().setKV(MOOD_STYLE_KEY, v);

const svg = (size: number, children: ReactNode) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

function Face({ level }: { level: number }) {
  const eyes = level === 1
    ? <><path d="M8 10.2l2.2-.9" /><path d="M16 10.2l-2.2-.9" /><circle cx="9.2" cy="11.6" r=".55" fill="currentColor" /><circle cx="14.8" cy="11.6" r=".55" fill="currentColor" /></>
    : level === 5
      ? <><path d="M7.9 10.6q1.3-1.6 2.6 0" /><path d="M13.5 10.6q1.3-1.6 2.6 0" /></>
      : <><circle cx="9.2" cy="10.4" r=".9" fill="currentColor" stroke="none" /><circle cx="14.8" cy="10.4" r=".9" fill="currentColor" stroke="none" /></>;
  const mouth = [
    <path key={1} d="M8.4 16.8q3.6-3.4 7.2 0" />,
    <path key={2} d="M8.8 15.9q1.6-1 3.2-.2t3.2-.2" />,
    <path key={3} d="M9 15.4h6" />,
    <path key={4} d="M8.6 14.4q3.4 3 6.8 0" />,
    <path key={5} d="M8 13.6h8q-.6 4.4-4 4.4t-4-4.4z" fill="currentColor" fillOpacity=".18" />,
  ][level - 1];
  return <><circle cx="12" cy="12" r="9" />{eyes}{mouth}</>;
}

const CLOUD = 'M7.2 17.6h9.6a3.4 3.4 0 0 0 .3-6.8 5 5 0 0 0-9.5-1.1 3.6 3.6 0 0 0-.4 7.9z';
function Weather({ level }: { level: number }) {
  if (level === 1) return <><path d={CLOUD} transform="translate(0 -3)" /><path d="M12.6 15.6l-2 3.4h3l-2 3.4" /></>;
  if (level === 2) return <><path d={CLOUD} transform="translate(0 -3)" /><path d="M9 17.2l-.8 2.2M12.4 17.2l-.8 2.2M15.8 17.2l-.8 2.2" /></>;
  if (level === 3) return <path d={CLOUD} transform="translate(0 -1)" />;
  if (level === 4) return <><circle cx="15.6" cy="8" r="3" /><path d="M15.6 2.6v1.2M20.9 8h-1.2M19.4 4.2l-.8.8" /><path d={CLOUD} transform="translate(-2.4 2.2) scale(.92)" /></>;
  return <><circle cx="12" cy="12" r="4.2" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" /></>;
}

export function MoodIcon({ level, size = 28, style }: { level: number; size?: number; style?: MoodStyle }) {
  const own = useMoodStyle();
  const s = style ?? own;
  return svg(size, s === 'weather' ? <Weather level={level} /> : <Face level={level} />);
}
