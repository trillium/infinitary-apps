/**
 * The part of a card's head that its bars took as they left (`--bars-head` on the body, app/stage/fork_readingRoom.ts).
 * The words are already held in place as those rows leave, and a second move would scroll them away.
 */
export const barsHead = (body: HTMLElement): number =>
  Number.parseFloat(body.style.getPropertyValue("--bars-head")) || 0;
