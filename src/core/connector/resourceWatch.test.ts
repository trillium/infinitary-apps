import { afterEach, describe, expect, it, vi } from "vitest";
import { ResourceWatch } from "./resourceWatch";

afterEach(() => {
  vi.restoreAllMocks();
});

// The reviews of the connector's resource watch: a read round that throws must
// not stop the rounds after it, or a subscriber hears nothing more until the
// app restarts, and the change that round read must still be told.
describe("ResourceWatch", () => {
  it("tells the change of a round that threw on the next round, and only once", async () => {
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
    await vi.waitFor(() =>
      expect(warned).toHaveBeenCalledWith(
        "[connector] a resource watch round failed: connector.json could not be read",
      ),
    );

    // A first mate reply reaches no card, and the cards have not changed since.
    watch.pushed("inf:event");
    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 2000 })).toEqual([
      "infinitary://cards",
    ]);

    watch.pushed("inf:cards");
    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 500 })).toEqual([]);
  });
});
