import type { Pinned } from "@shared/fork_screenMoves";
import { onFramePress } from "../plugins/frames/fork_framePress";
import { frontCardOf, frontRecordOf } from "./screenReport";
import type { ShellState } from "./store";
import { useShellStore } from "./store";

/**
 * What a program pinned in front on this screen (docs/screens.md, "Moving what
 * a screen shows"). A pin names who holds it and what it holds, keeps that in
 * front against what would take the front - a card that holds its place, a
 * show by another program - and lifts when the person presses a key, clicks or
 * taps here, when the program shows with pin false, or when the card closes.
 */

export type Pin = { by: string; card: string } | { by: string; task: string; tab: string };

let held: Pin | null = null;
const listeners = new Set<() => void>();

/** Who holds the front, as a screen reports it. */
export function pinnedNow(): Pinned | null {
  return held ? { by: held.by } : null;
}

export function pinHeld(): Pin | null {
  return held;
}

/** Calls `listener` whenever a pin is set or lifted; returns how to stop. */
export function onPinChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setPin(next: Pin | null): void {
  if (held === next) return;
  held = next;
  for (const listener of [...listeners]) listener();
}

/** Whether the front is what the pin holds. */
function holdsFront(pin: Pin, state: ShellState): boolean {
  if ("card" in pin) return frontCardOf(state) === pin.card;
  const record = frontRecordOf(state);
  return record?.task === pin.task && record.tab === pin.tab;
}

/** Whether the pinned card is gone, which lifts the pin: a record's task never is. */
function closed(pin: Pin, state: ShellState): boolean {
  return "card" in pin && !state.cards.some((card) => card.id === pin.card);
}

const PERSON_EVENTS = ["keydown", "pointerdown", "mousedown", "touchstart"] as const;

/**
 * Starts keeping the pin. `refront` puts the pinned place in front again; it
 * is called once per change of the stack, never in a loop, since a refused
 * go-to leaves the front as it was.
 */
export function startPinGuard(refront: (pin: Pin) => void): () => void {
  const lift = (event: Event) => {
    // Only a person's own press: a program's move dispatches no trusted event.
    if (event.isTrusted && held) setPin(null);
  };
  for (const name of PERSON_EVENTS)
    document.addEventListener(name, lift, { capture: true, passive: true });
  const stopFramePress = onFramePress(() => setPin(null));
  const stop = useShellStore.subscribe((state) => {
    if (!held) return;
    if (closed(held, state)) {
      setPin(null);
      return;
    }
    if (!holdsFront(held, state)) refront(held);
  });
  return () => {
    stop();
    stopFramePress();
    for (const name of PERSON_EVENTS) document.removeEventListener(name, lift, { capture: true });
    setPin(null);
  };
}

/** The window commands that move the front, which a pin refuses from outside. */
const FRONT_MOVING: ReadonlySet<string> = new Set([
  "cards.next",
  "cards.previous",
  "cards.back",
  "cards.next-new",
  "cards.go-to",
  "tasks.go-to",
]);

export function movesFront(command: string): boolean {
  return FRONT_MOVING.has(command);
}
