// Pure gesture rules for GWAP OS pull-to-refresh (no React, no browser state).

export const PULL_THRESHOLD = 72;
export const PULL_MAX = 112;

/** Rubber-band resistance: the indicator moves about half as far as the finger. */
export function pullDistance(dy: number) {
  if (dy <= 0) return 0;
  return Math.min(PULL_MAX, dy * 0.5);
}

/** Whether a gesture may start: at the very top, not mid-signature, not in a form field. */
export function canStartPull(scrollTop: number, target: EventTarget | null, signatureInFlight: boolean) {
  if (scrollTop > 0) return false;
  if (signatureInFlight) return false;
  const el = target as Element | null;
  if (el?.closest?.("input, textarea, select, [contenteditable='true'], [data-no-pull-refresh]")) return false;
  return true;
}
