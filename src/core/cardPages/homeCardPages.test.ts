/**
 * The pages through the real card stack (FORK-495): the note is one stack
 * card revised in place, its buttons answer through `CardActions`, and the
 * address reaches only the press that asked.
 */
import { cardPageNoteId } from "@shared/cardPages";
import { describe, expect, it } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { Screens } from "../devices/screens";
import { startHomeCardPages } from "./homeCardPages";

fakeCrewTimersEachTest();

function started() {
  const h = setup(fakeCrewmate());
  const dataDir = scratchDir("home-card-pages-");
  for (const id of ["card-a", "card-b"]) {
    h.supervisor.cards.hostCards.raiseHostCard({
      id,
      title: `Question ${id}`,
      meta: "the app",
      body: "<p>Decide.</p>",
      actions: [{ id: "go", label: "Go", variant: "primary" }],
    });
  }
  const pages = startHomeCardPages({
    dataDir,
    cardStore: h.cardStore,
    supervisor: h.supervisor,
    ticker: { now: () => 5_000, register: () => () => {} },
    screens: new Screens({ devices: () => [], now: () => 5_000, send: () => {} }),
    secrets: () => ({ approvingDevices: () => [] }),
    host: {},
  }).cardPages;
  pages.serveWith({ address: (id, key) => `http://127.0.0.1:9/p/${id}#${key}` });
  return { h, pages };
}

describe("the pages' note on the card stack", () => {
  it("refuses unknown ids by name, raises one note and revises it on the same ids", () => {
    const { h } = started();
    const answer = (ids: string[], title: string) =>
      h.supervisor.hostOps.gatherCards("task-1", { cardIds: ids, title });
    expect(answer(["card-nope"], "Review")).toContain("card-nope");

    const first = answer(["card-a", "card-b", "card-nope"], "Review one");
    expect(first).toMatch(/Page pg-[0-9a-f]{12} made/);
    expect(first).toContain("Refused: card-nope");
    const pageId = /pg-[0-9a-f]{12}/.exec(first)?.[0] as string;
    expect(h.supervisor.cards.get(cardPageNoteId(pageId))?.title).toContain("Review one");

    const second = answer(["card-b", "card-a"], "Review two");
    expect(second).toContain(`Page ${pageId} revised`);
    // One id for the page, so the second call replaced the first note rather than adding another.
    expect(h.supervisor.cards.get(cardPageNoteId(pageId))?.title).toContain("Review two");
  });

  it("answers End the page by ending the page, so the same ids make a new one and the old address is dead", () => {
    const { h, pages } = started();
    const text = h.supervisor.hostOps.gatherCards(undefined, {
      cardIds: ["card-a"],
      title: "Review",
    });
    const pageId = /pg-[0-9a-f]{12}/.exec(text)?.[0] as string;
    h.supervisor.cardActions.act(cardPageNoteId(pageId), "end-card-page", "chrome");
    expect(pages.open(pageId)).toBeUndefined();
    const again = h.supervisor.hostOps.gatherCards(undefined, {
      cardIds: ["card-a"],
      title: "Review",
    });
    expect(again).toContain("made");
    expect(again).not.toContain(pageId);
  });

  it("answers Open the page with the address for the pressing view only once a listener serves", async () => {
    const { h } = started();
    const text = h.supervisor.hostOps.gatherCards("task-1", {
      cardIds: ["card-a"],
      title: "Review",
    });
    const pageId = /pg-[0-9a-f]{12}/.exec(text)?.[0] as string;
    // The stack sends on a timer; the window's own press path sends at once, as here.
    h.supervisor.cards.flushBroadcast();
    const pressed = h.supervisor.cardActions.act(
      cardPageNoteId(pageId),
      "open-card-page",
      "chrome",
    );
    expect(pressed.effect).toMatchObject({
      kind: "open",
      target: "card-page",
      cardPage: { address: expect.stringContaining(`/p/${pageId}#`) },
    });
    // The note the press took down comes back on the next turn of the event loop.
    await new Promise((turned) => setImmediate(turned));
    h.supervisor.cards.flushBroadcast();
    const sent = JSON.stringify(h.cardBroadcasts);
    expect(sent).toContain(cardPageNoteId(pageId));
    // The address rides the press's answer alone, never the note, the tool text or a later broadcast.
    const key = (pressed.effect as { cardPage: { address: string } }).cardPage.address.split(
      "#",
    )[1] as string;
    expect(`${text}${sent}`).not.toContain(key);
  });
});
