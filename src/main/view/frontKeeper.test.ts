import type { BrowserViewer } from "@core/browser/browserViews";
import { describe, expect, it } from "vitest";
import { FrontKeeper } from "./frontKeeper";

// The review of 3212f2f: pages share one connection, so a page that goes and a redial must
// reach the first mate as `gone` and as a resend of the pages still kept.
describe("the pages kept for the first mate", () => {
  const page = () => {
    const listeners: (() => void)[] = [];
    const viewer: BrowserViewer = { show: () => {}, onGone: (each) => listeners.push(each) };
    return {
      viewer,
      end: () => {
        for (const each of listeners.splice(0)) each();
      },
    };
  };
  const word = (source: string, cardId: string) => ({
    shows: { kind: "card", cardId },
    inFront: true,
    here: true,
    touchedAt: null,
    via: "window",
    source,
  });

  it("tells a page that goes as gone, once, and resends only the pages still kept at a redial", () => {
    const sent: unknown[][] = [];
    const keeper = new FrontKeeper(async (args) => void sent.push(args));
    const main = page();
    const panel = page();
    keeper.keep([word("main", "a")], main.viewer);
    keeper.keep([word("panel", "b")], panel.viewer);
    keeper.keep([word("panel", "c")], panel.viewer);

    panel.end();
    expect(sent).toEqual([[{ ...word("panel", "c"), gone: true }]]);

    sent.length = 0;
    keeper.again();
    expect(sent).toEqual([[word("main", "a")]]);
  });

  it("resends pages in the order they were last reported", () => {
    const sent: unknown[][] = [];
    const keeper = new FrontKeeper(async (args) => void sent.push(args));
    keeper.keep([word("main", "a")], page().viewer);
    keeper.keep([word("panel", "b")], page().viewer);
    keeper.keep([word("main", "c")]);
    keeper.again();
    expect(sent).toEqual([[word("panel", "b")], [word("main", "c")]]);
  });

  it("forgets a page that said it was gone itself, and keeps nothing without a source", () => {
    const sent: unknown[][] = [];
    const keeper = new FrontKeeper(async (args) => void sent.push(args));
    const main = page();
    keeper.keep([word("main", "a")], main.viewer);
    keeper.keep([{ ...word("main", "a"), gone: true }]);
    keeper.keep([{ shows: { kind: "nothing" } }]);
    keeper.again();
    main.end();
    expect(sent).toEqual([]);
  });
});
