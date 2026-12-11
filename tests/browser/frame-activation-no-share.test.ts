import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { guardFrameActivation } from "../../src/renderer/src/plugins/frames/frameActivation";

/**
 * Source: a desk browser that opened the web view over plain http at a
 * tailnet address logged an uncaught "navigator.share is not a function" on
 * each pointer move over the page while a card body's frame held focus, and
 * on each click back on the page. A browser defines Web Share only in a
 * secure context (docs/web-view.md, "A page that is not a secure context").
 *
 * This page is served from localhost, a secure context, with Web Share on as
 * the window has it (docs/testing.md, "The browser layer"), so the test takes
 * `navigator.share` away as a page over plain http has it, and puts it back.
 */

let stop: (() => void) | undefined;
const made: Element[] = [];
afterEach(() => {
  stop?.();
  stop = undefined;
  for (const element of made.splice(0)) element.remove();
  Reflect.deleteProperty(navigator, "share");
});

test("a page without Web Share throws nothing as focus leaves a frame for the page", async () => {
  Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
  const thrown: string[] = [];
  const heard = (event: ErrorEvent) => thrown.push(event.message);
  window.addEventListener("error", heard);
  try {
    stop = guardFrameActivation();
    const frame = document.createElement("iframe");
    frame.title = "A card body";
    frame.srcdoc = "<p style='margin:0;height:100vh'>Click anywhere in this body.</p>";
    frame.style.cssText = "display:block;width:320px;height:120px;border:0";
    const loaded = new Promise((resolve) =>
      frame.addEventListener("load", resolve, { once: true }),
    );
    const content = document.createElement("p");
    content.textContent = "The page's own content";
    content.style.cssText = "width:320px;height:80px;margin:0";
    made.push(frame, content);
    document.body.append(frame, content);
    await loaded;

    // The captain's click in the frame: the frame holds focus, and the page
    // holds the click's activation, which the guard would spend.
    await userEvent.click(frame);
    expect(document.activeElement).toBe(frame);
    expect(navigator.userActivation.isActive).toBe(true);
    // The pointer crosses the page's own content, then clicks it, which
    // brings focus back to the page.
    await userEvent.hover(content);
    await userEvent.click(content);
    expect(document.activeElement).not.toBe(frame);

    expect(thrown).toEqual([]);
  } finally {
    window.removeEventListener("error", heard);
  }
});
