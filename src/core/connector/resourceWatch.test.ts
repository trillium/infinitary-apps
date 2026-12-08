import { afterEach, describe, expect, it, vi } from "vitest";
import { ResourceWatch } from "./resourceWatch";

afterEach(() => {
  vi.restoreAllMocks();
});

// The reviews of the connector's resource watch: a read round that throws must
// not stop the rounds after it, or a subscriber hears nothing more until the
// app restarts, and the change that round read must be read again with no push
// and told, once to each session; a listen that throws must leave its change
// for the next listen.
describe("ResourceWatch", () => {
  it("reads a round that threw again with no push, and tells its change once", async () => {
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
      retryMs: 0,
    });
    watch.seen("infinitary://cards", { cards });

    cards = [...cards, { id: "card-crawl", title: "Stop the nightly crawl?" }];
    watch.pushed("inf:cards");
    await vi.waitFor(() =>
      expect(warned).toHaveBeenCalledWith(
        "[connector] a resource watch round failed: connector.json could not be read",
      ),
    );

    // No push follows: the watch's own next round must read the cards again.
    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 2000 })).toEqual([
      "infinitary://cards",
    ]);

    watch.pushed("inf:cards");
    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 500 })).toEqual([]);
  });

  it("tells no session of a round that threw, then each once on the round after", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    let cards = [{ id: "card-ship", title: "Ship the release?" }];
    let askedOfNotes = 0;
    const watch = new ResourceWatch({
      store: {
        subscriptions: () => [
          { service: "chat-bridge", session: "a3b9b2db43a3d0fb", uris: ["infinitary://cards"] },
          { service: "note-taker", session: "5f0c7e19d2b4a688", uris: ["infinitary://cards"] },
        ],
        heardFrom: () => {},
        closeSession: () => {},
      },
      read: async () => ({ cards }),
      hears: (service) => {
        if (service !== "note-taker") return true;
        askedOfNotes += 1;
        if (askedOfNotes === 1) throw new Error("connector.json could not be read");
        return true;
      },
      gatherMs: 0,
      retryMs: 1000,
    });
    watch.seen("infinitary://cards", { cards });

    cards = [...cards, { id: "card-crawl", title: "Stop the nightly crawl?" }];
    watch.pushed("inf:cards");
    await vi.waitFor(() =>
      expect(warned).toHaveBeenCalledWith(
        "[connector] a resource watch round failed: connector.json could not be read",
      ),
    );
    // chat-bridge comes first in the list, so a round that told it before
    // asking about note-taker would have told it already. The listen answers
    // at once, before the round after starts.
    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 0 })).toEqual([]);

    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 2000 })).toEqual([
      "infinitary://cards",
    ]);
    expect(await watch.listen("note-taker", "5f0c7e19d2b4a688", { waitMs: 2000 })).toEqual([
      "infinitary://cards",
    ]);

    watch.pushed("inf:cards");
    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 500 })).toEqual([]);
  });

  it("keeps a change for the next listen when a listen throws", async () => {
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
      // The round's tell asks first; the listen's own question is the second.
      hears: () => {
        heard += 1;
        if (heard === 2) throw new Error("connector.json could not be read");
        return true;
      },
      gatherMs: 0,
    });
    watch.seen("infinitary://cards", { cards });

    cards = [...cards, { id: "card-crawl", title: "Stop the nightly crawl?" }];
    watch.pushed("inf:cards");
    await expect(watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 2000 })).rejects.toThrow(
      "connector.json could not be read",
    );

    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 500 })).toEqual([
      "infinitary://cards",
    ]);
  });
});
