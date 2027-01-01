/**
 * The title lines a maximized card draws at the top of its scrolling body (`data-card-scroll-lead`, docs/renderer.md,
 * "More room for cards"). On any other card the same lines stand in the head, above the body.
 */
const leadOf = (body: HTMLElement) =>
  body.querySelector<HTMLElement>(":scope > [data-card-scroll-lead]");

/** How far those lines push the card's words down. */
export const scrollLead = (body: HTMLElement): number => leadOf(body)?.offsetHeight ?? 0;

/**
 * The part of a card's head that stands elsewhere than above its body: the title lines inside it, and the rows its bars
 * took as they left (`--bars-head`). The words are already held in place as those leave (app/stage/fork_readingRoom.ts),
 * and a second move would scroll them away.
 */
export const headElsewhere = (body: HTMLElement): number =>
  scrollLead(body) + (Number.parseFloat(body.style.getPropertyValue("--bars-head")) || 0);

/**
 * Has `resize` hear those lines too, as they come and go with the card's size: a line a revision adds to them, such as
 * Revised, moves the words and changes no size of the body's. Returns the end of it.
 */
export function watchScrollLead(body: HTMLElement, resize: ResizeObserver): () => void {
  let watched: HTMLElement | null = null;
  const watch = () => {
    const lead = leadOf(body);
    if (lead === watched) return;
    if (watched) resize.unobserve(watched);
    if (lead) resize.observe(lead);
    watched = lead;
  };
  const changes = new MutationObserver(watch);
  changes.observe(body, { childList: true });
  watch();
  return () => changes.disconnect();
}
