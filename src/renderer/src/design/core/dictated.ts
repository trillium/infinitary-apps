/**
 * Says which text the built-in dictation is about to write into a message
 * box. Its words reach the box as a new value with no input event, so a box
 * that acts on an edit (./useLineEnder) hears of them here. Said before the
 * write, which may draw at once.
 */
const listeners = new Set<(value: string) => void>();

export function sayDictated(value: string): void {
  for (const listener of listeners) listener(value);
}

export function onDictated(listener: (value: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
