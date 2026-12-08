import { afterEach, describe, expect, it, vi } from "vitest";
import { ResourceWatch } from "./resourceWatch";

afterEach(() => {
  vi.restoreAllMocks();
});

// The review of the connector's resource watch: a read round that throws must
// not stop the rounds after it, or a subscriber hears nothing more until the
// app restarts.
describe("ResourceWatch", () => {
  it("reads and tells again after a round that threw", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    let cards = [{ id: "card-ship", title: "Ship the release?" }];
    let heard = 0;
    const watch = new ResourceWatch({
      store: {
        subscriptions: () => [
          { service: "chat-bridge", session: "a3b9b2db43a3d0fb", uris: ["infinitary://cards"] },
        ],
        heardFrom: () => {},
        closeSession: () => {},
      },
      read: async () => ({ cards }),
      hears: () => {
        heard += 1;
        if (heard === 1) throw new Error("connector.json could not be read");
        return true;
      },
      gatherMs: 0,
    });
    watch.seen("infinitary://cards", { cards });

    cards = [...cards, { id: "card-crawl", title: "Stop the nightly crawl?" }];
    watch.pushed("inf:cards");
    await vi.waitFor(() => expect(heard).toBe(1));

    cards = [...cards, { id: "card-notes", title: "Keep these notes?" }];
    watch.pushed("inf:cards");
    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 2000 })).toEqual([
      "infinitary://cards",
    ]);
    expect(warned).toHaveBeenCalledWith(
      "[connector] a resource watch round failed: connector.json could not be read",
    );
  });
});
