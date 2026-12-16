/** A light tick (Android; iPhones ignore vibration in web apps). Never throws. */
export function haptic(ms = 10) {
  try { if (typeof navigator !== 'undefined' && 'vibrate' in navigator && !matchMedia('(prefers-reduced-motion: reduce)').matches) navigator.vibrate(ms); } catch { /* ignore */ }
}
