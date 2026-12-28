/**
 * The bolt a task's Fast path control wears: Lucide's zap, outlined on a task
 * that is not on the fast path and filled on one that is, so the glyph says the
 * state and a press changes it. Drawn in the control's own color.
 */
export function FastPathGlyph({ on, size = 14 }: { on: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-fast-path-glyph={on ? "on" : "off"}
    >
      <path
        d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"
        fill={on ? "currentColor" : "none"}
      />
    </svg>
  );
}
