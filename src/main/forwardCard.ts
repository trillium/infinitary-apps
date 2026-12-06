/**
 * What the computer does with a card sent from the phone (docs/view.md,
 * "Showing a card on the other device"): a window in front takes the card
 * where it stands; otherwise it is also kept and told to the window, so it is
 * the front card whenever the window is next seen, and one quiet notification
 * announces it; where nothing can announce it the card is only kept and told.
 * It never opens a window the captain did not ask for.
 */
export type ForwardCardHost = {
  /** A window that can show the card has the focus; a focused card overlay does not count. */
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
    // The card also waits for the window and the window is told, so it is at the front when the window comes up.
    host.note();
    win?.tell();
    host.notify();
    return "notified";
  }
  host.note();
  win?.tell();
  return "kept";
}

/**
 * A card sent from the phone, announced by what the window's host can do
 * (`HostNotifications`): the one place the home shell and a view window turn
 * `inf:cards:sent-forward` into a notice. A replay and a send to the phone are old news here.
 */
export function announceSentForward(
  notifications: {
    show: (notice: { title: string; body: string; cardId: string }) => void;
    forward?: ((notice: { title: string; body: string; cardId: string }) => void) | undefined;
  },
  sent: { cardId: string; to: string },
  words: { title: string; body: string },
): void {
  if (sent.to !== "computer") return;
  const notice = { ...words, cardId: sent.cardId };
  if (notifications.forward) notifications.forward(notice);
  else notifications.show(notice);
}

/**
 * The window a sent card goes to, from the app's front windows only: the card
 * overlay is never one of them, so a focused overlay is not "in front" and the
 * card is announced instead of silently noted.
 */
export function windowForSentCard<W extends { isFocused: () => boolean }>(
  front: readonly W[],
): { win: W | undefined; inFront: boolean } {
  const focused = front.find((win) => win.isFocused());
  return { win: focused ?? front[0], inFront: focused !== undefined };
}
