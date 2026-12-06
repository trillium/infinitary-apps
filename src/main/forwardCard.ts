/**
 * What the computer does with a card sent from the phone (docs/view.md,
 * "Showing a card on the other device"): a window in front takes the card
 * where it stands; otherwise one quiet notification announces it; where
 * nothing can announce it the card is kept for the window's next look. It
 * never opens a window the captain did not ask for.
 */
export type ForwardCardHost = {
  /** A window of the app has the focus. */
  inFront: () => boolean;
  /** The first window that can take the card, when one is open. */
  window: () => { tell: () => void } | undefined;
  canNotify: () => boolean;
  notify: () => void;
  /** Keeps the card for the window to take (`noteNotifiedCard`). */
  note: () => void;
};

export function forwardCard(host: ForwardCardHost): "front" | "notified" | "kept" {
  const win = host.window();
  if (win && host.inFront()) {
    host.note();
    win.tell();
    return "front";
  }
  if (host.canNotify()) {
    host.notify();
    return "notified";
  }
  host.note();
  win?.tell();
  return "kept";
}
