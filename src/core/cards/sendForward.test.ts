// Intent: the captain's ask "a button to send this card to the forefront of the desktop app and vice versa. Any active card" (INA-174).
import type { SentForward } from "@shared/cardSendForward";
import type { Card } from "@shared/cards";
import { describe, expect, it } from "vitest";
import { sendForward } from "./sendForward";

const card = (over: Partial<Card> = {}) =>
  ({ id: "card-1", title: "Merge the footer fix", ...over }) as Card;

function setup(
  opts: {
    open?: Card;
    phones?: number;
    pushed?: number;
    inReach?: number;
    takesPushes?: number;
  } = {},
) {
  const told: SentForward[] = [];
  const restored: string[] = [];
  const pushed: string[] = [];
  const open = "open" in opts ? opts.open : card();
  const deps = {
    cards: {
      shown: (id: string) => (open && open.id === id ? open : undefined),
      showOpenCard: (id: string) => void restored.push(id),
    },
    pairedPhones: () => opts.phones ?? 1,
    phonesInReach: () => opts.inReach ?? 1,
    pushTargets: () => opts.takesPushes ?? 1,
    pushToPhones: (c: Card) => {
      pushed.push(c.id);
      return opts.pushed ?? 1;
    },
    tell: (s: SentForward) => void told.push(s),
  };
  return { deps, told, restored, pushed };
}

describe("sendForward", () => {
  it("sends an open card to the phone, restoring it and sealing a push", () => {
    const t = setup({ pushed: 2 });
    expect(sendForward(t.deps, "card-1", "phone")).toEqual({ phones: 2 });
    expect(t.told).toEqual([{ cardId: "card-1", to: "phone", from: "computer" }]);
    expect(t.pushed).toEqual(["card-1"]);
  });

  it("refuses a phone out of reach that takes no push, and sends when it is in reach or takes one", () => {
    const refused = setup({ inReach: 0, takesPushes: 0 });
    expect(sendForward(refused.deps, "card-1", "phone")).toEqual({ refusal: "out-of-reach" });
    expect(refused.told).toEqual([]);
    expect(refused.pushed).toEqual([]);
    expect(sendForward(setup({ inReach: 0 }).deps, "card-1", "phone")).toEqual({ phones: 1 });
    expect(sendForward(setup({ takesPushes: 0 }).deps, "card-1", "phone")).toEqual({ phones: 1 });
    expect(sendForward(setup({ inReach: 0, takesPushes: 0 }).deps, "card-1", "computer")).toEqual({
      phones: 0,
    });
  });

  it("answers the phones in reach when no push went out, and none when no phone was reached", () => {
    expect(sendForward(setup({ pushed: 0, inReach: 2 }).deps, "card-1", "phone")).toEqual({
      phones: 2,
    });
    expect(sendForward(setup({ pushed: 0, inReach: 0 }).deps, "card-1", "phone")).toEqual({
      phones: 0,
    });
  });

  it("brings a put-aside card back first, and leaves a card on the stage alone", () => {
    const aside = setup({ open: card({ minimized: true }) });
    sendForward(aside.deps, "card-1", "phone");
    expect(aside.restored).toEqual(["card-1"]);
    const staged = setup();
    sendForward(staged.deps, "card-1", "phone");
    expect(staged.restored).toEqual([]);
  });

  it("sends a card to the computer without pushing to any phone", () => {
    const t = setup();
    expect(sendForward(t.deps, "card-1", "computer")).toEqual({ phones: 0 });
    expect(t.told).toEqual([{ cardId: "card-1", to: "computer", from: "phone" }]);
    expect(t.pushed).toEqual([]);
  });

  it("refuses a card that is not shown", () => {
    const t = setup({ open: undefined });
    expect(sendForward(t.deps, "card-1", "phone")).toEqual({ refusal: "not-open" });
    expect(t.told).toEqual([]);
  });

  it("refuses a card that has ended", () => {
    const t = setup({
      open: card({ ended: { by: "crewmate", at: 1, line: "The crewmate ended this card." } }),
    });
    expect(sendForward(t.deps, "card-1", "computer")).toEqual({ refusal: "not-open" });
    expect(t.restored).toEqual([]);
  });

  it("refuses the phone when none is paired, and changes nothing", () => {
    const t = setup({ phones: 0 });
    expect(sendForward(t.deps, "card-1", "phone")).toEqual({ refusal: "no-phone" });
    expect(t.restored).toEqual([]);
    expect(t.told).toEqual([]);
  });
});
