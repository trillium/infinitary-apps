/**
 * The day every first screen opens on. The saved list holds the top bar's
 * December door (docs/usage.md), which no other month draws.
 */
const OPENED_AT = new Date(2026, 11, 15, 12).getTime();

/**
 * The frame's own clock, moving on from OPENED_AT; the story keeps the page's.
 * Call it before the app starts in `doc`, which reads the day as it draws.
 * These lines are upstream's 152aad591, ahead of the merge that brings it
 * (.capabilities/upstream-catch-up-fixups.md).
 */
export function openInDecember(doc: Document) {
  const clock = doc.createElement("script");
  clock.textContent = `{
      const ahead = Date.now() - ${OPENED_AT};
      window.Date = class extends Date {
        constructor(...at) {
          super(...(at.length ? at : [window.Date.now()]));
        }
        static now() {
          return super.now() - ahead;
        }
      };
    }`;
  doc.head.append(clock);
}
