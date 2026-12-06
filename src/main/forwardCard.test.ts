// Intent: the captain's ask "a button to send this card to the forefront of the desktop app and vice versa" (INA-174); review finding F4: no window is opened for a send.
import { describe, expect, it } from "vitest";
import { announceSentForward, forwardCard, windowForSentCard } from "./forwardCard";

function host(over: { inFront?: boolean; window?: boolean; canNotify?: boolean }) {
  const calls: string[] = [];
  return {
    calls,
    host: {
      inFront: () => over.inFront ?? false,
      window: () => (over.window === false ? undefined : { tell: () => void calls.push("tell") }),
      canNotify: () => over.canNotify ?? true,
      notify: () => void calls.push("notify"),
      note: () => void calls.push("note"),
    },
  };
}

describe("forwardCard", () => {
  it("brings the card to a window in front without a notification", () => {
    const h = host({ inFront: true });
    expect(forwardCard(h.host)).toBe("front");
    expect(h.calls).toEqual(["note", "tell"]);
  });

  it("notes the card and tells the window, then posts one notification, when the window is behind other apps", () => {
    const h = host({});
    expect(forwardCard(h.host)).toBe("notified");
    expect(h.calls).toEqual(["note", "tell", "notify"]);
  });

  it("notes the card and posts a notification, and opens nothing, when no window is open", () => {
    const h = host({ window: false });
    expect(forwardCard(h.host)).toBe("notified");
    expect(h.calls).toEqual(["note", "notify"]);
  });

  it("keeps the card for the window when nothing can post", () => {
    const h = host({ canNotify: false });
    expect(forwardCard(h.host)).toBe("kept");
    expect(h.calls).toEqual(["note", "tell"]);
    const none = host({ canNotify: false, window: false });
    expect(forwardCard(none.host)).toBe("kept");
    expect(none.calls).toEqual(["note"]);
  });
});

describe("announceSentForward", () => {
  const words = { title: "Card sent from your phone", body: "Merge the footer fix" };
  const notifications = () => {
    const calls: string[] = [];
    return {
      calls,
      show: () => void calls.push("show"),
      forward: () => void calls.push("forward"),
    };
  };

  it("hands a card sent to the computer to the host's forward", () => {
    const n = notifications();
    announceSentForward(n, { cardId: "card-1", to: "computer" }, words);
    expect(n.calls).toEqual(["forward"]);
  });

  it("falls back to an ordinary notification on a host that cannot forward", () => {
    const n = notifications();
    announceSentForward({ show: n.show }, { cardId: "card-1", to: "computer" }, words);
    expect(n.calls).toEqual(["show"]);
  });

  it("says nothing for a card sent to the phone", () => {
    const n = notifications();
    announceSentForward(n, { cardId: "card-1", to: "phone" }, words);
    expect(n.calls).toEqual([]);
  });
});

describe("windowForSentCard", () => {
  const win = (focused: boolean) => ({ isFocused: () => focused });
  it("is not in front while only the card overlay (not a front window) has the focus", () => {
    const front = [win(false), win(false)];
    expect(windowForSentCard(front)).toEqual({ win: front[0], inFront: false });
  });
  it("targets the focused front window", () => {
    const front = [win(false), win(true)];
    expect(windowForSentCard(front)).toEqual({ win: front[1], inFront: true });
  });
  it("finds no window when none is open", () => {
    expect(windowForSentCard([])).toEqual({ win: undefined, inFront: false });
  });
});
