// ============================================================================
// ClearLedger — Motion Configuration
//
// One timing model for the whole app:
//   150ms micro interactions · 250ms page/overlay transitions
//   cubic-bezier(0.2, 0, 0, 1)
//
// JS animations should use `motionMs()` so reduced-motion users get instant
// state changes while keeping the same call sites.
// ============================================================================

export const MOTION = {
  micro: 150,
  page: 250,
  ease: 'cubic-bezier(0.2, 0, 0, 1)',
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
};

export function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function motionMs(ms) {
  return prefersReducedMotion() ? 0 : ms;
}

export function scrollBehavior() {
  return prefersReducedMotion() ? 'auto' : 'smooth';
}
