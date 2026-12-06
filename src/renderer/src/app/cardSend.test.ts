// Intent: the captain's ask "a button to send this card to the forefront of the desktop app and vice versa. Any active card" (INA-174).
import * as m from "@shared/i18n/messages.generated";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  canShowOnPhone,
  cardSendState,
  resetCardSend,
  SENT_CHECK_MS,
  showOnPhone,
  startCardSend,
} from "./cardSend";

function answerWith(answer: unknown) {
  const sendForward = vi.fn(async () => answer);
  vi.stubGlobal("window", { infinitary: { cards: { sendForward } } });
  return sendForward;
}

describe("Show on phone", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetCardSend();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("is offered only with a paired phone and a first mate that lists the change", () => {
    expect(canShowOnPhone({ phonePaired: true, homeLists: true })).toBe(true);
    expect(canShowOnPhone({ phonePaired: true, homeLists: false })).toBe(false);
    expect(canShowOnPhone({ phonePaired: false, homeLists: true })).toBe(false);
  });

  it("asks for the card to go to the phone and shows the check for two seconds", async () => {
    const send = answerWith({ phones: 1 });
    await showOnPhone("card-1");
    expect(send).toHaveBeenCalledWith("card-1", "phone");
    expect(cardSendState().sent).toBe("card-1");
    vi.advanceTimersByTime(SENT_CHECK_MS);
    expect(cardSendState().sent).toBeNull();
  });

  it("keeps words on the card and no check when the answer reached no phone", async () => {
    answerWith({ phones: 0 });
    await showOnPhone("card-1");
    expect(cardSendState()).toMatchObject({
      sent: null,
      refused: { cardId: "card-1", words: m.uiCardSendFailed() },
    });
  });

  it("keeps a refusal on the card in words and shows no check", async () => {
    answerWith({ refusal: "no-phone" });
    await showOnPhone("card-1");
    expect(cardSendState()).toMatchObject({
      sent: null,
      refused: { cardId: "card-1", words: m.uiCardSendNoPhone() },
    });
  });

  it("keeps the out-of-reach refusal on the card in its own words", async () => {
    answerWith({ refusal: "out-of-reach" });
    await showOnPhone("card-1");
    expect(cardSendState().refused).toEqual({
      cardId: "card-1",
      words: m.uiCardSendOutOfReach(),
    });
    expect(m.uiCardSendOutOfReach()).not.toBe(m.uiCardSendNoPhone());
  });

  it("says it failed when the request throws", async () => {
    vi.stubGlobal("window", {
      infinitary: {
        cards: {
          sendForward: async () => {
            throw new Error("down");
          },
        },
      },
    });
    await showOnPhone("card-1");
    expect(cardSendState().refused?.words).toBe(m.uiCardSendFailed());
  });

  // Review F11: a home that cannot answer yet is asked again, and one without the change keeps the button away.
  it("asks the home again at the next device change when it could not answer, and hides the button for a home without the change", async () => {
    const phone = [{ system: "ios" }];
    let devicesHeard: (devices: unknown[]) => void = () => {};
    let healthy = false;
    const healthcheck = vi.fn(async () => {
      if (!healthy) throw new Error("out of reach");
      return { changes: ["something-else"] };
    });
    vi.stubGlobal("window", {
      infinitary: {
        app: { healthcheck },
        devices: {
          onDevices: (run: (devices: unknown[]) => void) => {
            devicesHeard = run;
          },
          list: async () => phone,
        },
      },
    });
    startCardSend();
    await vi.advanceTimersByTimeAsync(0);
    expect(cardSendState()).toMatchObject({ phonePaired: true, homeLists: false });
    healthy = true;
    devicesHeard(phone);
    await vi.advanceTimersByTimeAsync(0);
    expect(healthcheck).toHaveBeenCalledTimes(2);
    expect(canShowOnPhone(cardSendState())).toBe(false);
  });
});
