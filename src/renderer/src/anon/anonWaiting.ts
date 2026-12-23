/**
 * How long a frame stays unseen for anon mode's first answer at most: a page
 * whose bridge never answers (a page that stopped) is shown rather than
 * kept blank, and the frame's own watchdog speaks for it.
 */
export const ANON_WAIT_MS = 4_000;

/** The mark of a frame kept unseen, drawn by the rule `anonWaitFrame` adds to the window once. */
export const ANON_WAITING_MARK = "data-anon-waiting";

const timers = new WeakMap<HTMLIFrameElement, ReturnType<typeof setTimeout>>();
let ruled = false;

/**
 * Keeps a card's or a panel's frame unseen while anon mode writes its page's
 * first answer (`FrameAnon`), or shows it again. The frame still lays out and
 * runs, so its size and drawing are reported as ever; only its pixels wait.
 * It is a mark of its own, never the frame's style, which its mount owns.
 */
export function anonWaitFrame(frame: HTMLIFrameElement | null, waiting: boolean): void {
  if (!frame) return;
  clearTimeout(timers.get(frame));
  timers.delete(frame);
  if (!waiting) {
    frame.removeAttribute(ANON_WAITING_MARK);
    return;
  }
  if (!ruled) {
    ruled = true;
    const rule = frame.ownerDocument.createElement("style");
    rule.textContent = `iframe[${ANON_WAITING_MARK}]{opacity:0 !important}`;
    frame.ownerDocument.head.appendChild(rule);
  }
  frame.setAttribute(ANON_WAITING_MARK, "");
  timers.set(
    frame,
    setTimeout(() => anonWaitFrame(frame, false), ANON_WAIT_MS),
  );
}
