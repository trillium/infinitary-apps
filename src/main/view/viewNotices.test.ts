// Intent: the captain's ask "a button to send this card to the forefront of the desktop app and vice versa" (INA-174), for a window beside another program's first mate.
import type { HostNotifications } from "@core/host";
import * as m from "@shared/i18n/messages.generated";
import { describe, expect, it } from "vitest";
import { ViewNotices } from "./viewNotices";

function notices() {
  const forwarded: { title: string; body: string; cardId: string }[] = [];
  const shown: string[] = [];
  const host = {
    supported: () => true,
    focused: () => false,
    show: (n: { cardId: string }) => void shown.push(n.cardId),
    forward: (n: { title: string; body: string; cardId: string }) => void forwarded.push(n),
  } as unknown as HostNotifications;
  return { forwarded, shown, view: new ViewNotices(host, async () => []) };
}

describe("ViewNotices.sentForward", () => {
  it("forwards a card sent to the computer with its own words", () => {
    const n = notices();
    n.view.sentForward({ cardId: "card-1", to: "computer", from: "phone" }, false);
    expect(n.forwarded).toEqual([
      { title: m.noticeCardSentFromPhone(), body: "", cardId: "card-1" },
    ]);
  });

  it("ignores a replay, a send to the phone and a malformed push", () => {
    const n = notices();
    n.view.sentForward({ cardId: "card-1", to: "computer", from: "phone" }, true);
    n.view.sentForward({ cardId: "card-1", to: "phone", from: "computer" }, false);
    n.view.sentForward({ nonsense: true }, false);
    expect(n.forwarded).toEqual([]);
  });
});
