import { afterAll, expect } from "vitest";
import { freshPage } from "./freshPage";

// The browser project's setup (vitest.config.ts): before each file, a page
// holding nothing an earlier file left.
await freshPage();

// Throwaway Linux diagnosis, never merged: the files this session's page ran, in order, and what
// card-footer-whole-words read of its footer row at 900 wide.
// The tab's name outlives a navigation of its page, which a property of the page would not.
const top = window.top ?? window;
const path = expect.getState().testPath ?? location.href;
const seq: string[] = top.name.startsWith("[") ? JSON.parse(top.name) : [];
seq.push(`${path.split("/tests/browser/").pop()}@${Math.round(performance.timeOrigin)}@${top === window ? "same" : "framed"}`);
top.name = JSON.stringify(seq);
if (path.endsWith("card-footer-whole-words.test.tsx")) {
  afterAll(() => {
    const snaps = (globalThis as unknown as { __footerSnaps?: unknown[] }).__footerSnaps ?? [];
    throw new Error(`FOOTERDIAG ${JSON.stringify({ seq, snaps })}`);
  });
}
