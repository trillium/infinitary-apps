/**
 * A key or a click inside a card page's frame reaches the shell only as the
 * frame's own message, never as an event of the shell's document, so what
 * lifts a screen's pin (docs/screens.md, "Moving what a screen shows") hears it here.
 */
const listeners = new Set<() => void>();

/** Calls `listener` when the person presses a key or clicks in a card page's frame; returns how to stop. */
export function onFramePress(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function framePressed(): void {
  for (const listener of [...listeners]) listener();
}
