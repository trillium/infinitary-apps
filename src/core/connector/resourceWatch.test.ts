import { afterEach, describe, expect, it, vi } from "vitest";
import { ResourceWatch } from "./resourceWatch";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// The reviews of the connector's resource watch: a read round that throws must
// not stop the rounds after it, or a subscriber hears nothing more until the
// app restarts, and the change that round read must be read again with no push
// and told, once to each session, with a wait that grows up to a minute while
// the failure lasts; a listen that throws must leave its change for the next listen.
// A read that fails is not a change: an unchanged resource must tell nobody.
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

  // The review of the resource watch: a service can hear again with no
  // resume, as when the captain allows it again, and must then hear what its
  // session missed.
  it("tells a session what it missed once its service hears again with no resume", async () => {
    let allowed = false;
    let cards = [{ id: "card-ship", title: "Ship the release?" }];
    const watch = new ResourceWatch({
      store: {
        subscriptions: () => [
          { service: "chat-bridge", session: "a3b9b2db43a3d0fb", uris: ["infinitary://cards"] },
        ],
        heardFrom: () => {},
        closeSession: () => {},
      },
      read: async () => ({ cards }),
      hears: () => allowed,
      gatherMs: 0,
    });
    watch.seen("infinitary://cards", { cards });

    cards = [...cards, { id: "card-crawl", title: "Stop the nightly crawl?" }];
    watch.pushed("inf:cards");
    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 500 })).toEqual([]);

    allowed = true;
    const asked = Date.now();
    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 2000 })).toEqual([
      "infinitary://cards",
    ]);
    // Answered at once, not when the listen's wait ran out.
    expect(Date.now() - asked).toBeLessThan(1000);
    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 500 })).toEqual([]);
  });

  it("reads a resource again after its read fails, and tells nobody when it did not change", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cards = [{ id: "card-ship", title: "Ship the release?" }];
    let reads = 0;
    const watch = new ResourceWatch({
      store: {
        subscriptions: () => [
          { service: "chat-bridge", session: "a3b9b2db43a3d0fb", uris: ["infinitary://cards"] },
        ],
        heardFrom: () => {},
        closeSession: () => {},
      },
      read: async () => {
        reads += 1;
        if (reads === 1) throw new Error("database is locked");
        return { cards };
      },
      hears: () => true,
      gatherMs: 0,
      retryMs: 0,
    });
    watch.seen("infinitary://cards", { cards });

    watch.pushed("inf:cards");
    await vi.waitFor(() =>
      expect(warned).toHaveBeenCalledWith(
        "[connector] a resource watch round failed: database is locked",
      ),
    );
    await vi.waitFor(() => expect(reads).toBe(2));
    expect(await watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 500 })).toEqual([]);
  });

  it("waits twice as long after each further failed round, up to a minute", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const start = Date.now();
    const readAt: number[] = [];
    let cards = [{ id: "card-ship", title: "Ship the release?" }];
    const watch = new ResourceWatch({
      store: {
        subscriptions: () => [
          { service: "chat-bridge", session: "a3b9b2db43a3d0fb", uris: ["infinitary://cards"] },
        ],
        heardFrom: () => {},
        closeSession: () => {},
      },
      read: async () => {
        readAt.push(Date.now() - start);
        return { cards };
      },
      hears: () => {
        throw new Error("connector.json could not be read");
      },
      gatherMs: 0,
    });
    watch.seen("infinitary://cards", { cards });

    cards = [...cards, { id: "card-crawl", title: "Stop the nightly crawl?" }];
    watch.pushed("inf:cards");
    await vi.advanceTimersByTimeAsync(242_000);

    // Waits of 2, 4, 8, 16 and 32 seconds, then a minute each.
    expect(readAt).toEqual([0, 2_000, 6_000, 14_000, 30_000, 62_000, 122_000, 182_000, 242_000]);
  });

  it("reads a push at once while a failed round waits a minute for its retry", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let cards = [{ id: "card-ship", title: "Ship the release?" }];
    let failing = true;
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
        if (failing) throw new Error("connector.json could not be read");
        return true;
      },
      gatherMs: 0,
    });
    watch.seen("infinitary://cards", { cards });

    cards = [...cards, { id: "card-crawl", title: "Stop the nightly crawl?" }];
    watch.pushed("inf:cards");
    // Six failed rounds: the next retry is a minute away.
    await vi.advanceTimersByTimeAsync(62_000);

    failing = false;
    watch.pushed("inf:cards");
    const heard = watch.listen("chat-bridge", "a3b9b2db43a3d0fb", { waitMs: 1_000 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await heard).toEqual(["infinitary://cards"]);
  });
});
