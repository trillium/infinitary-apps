import { CARD_SEND_FORWARD, type SendForwardRefusal } from "@shared/cardSendForward";
import { isPhone } from "@shared/devices";
import * as m from "@shared/i18n/messages.generated";
import { useSyncExternalStore } from "react";

/**
 * What the card corner's Show on phone button knows (docs/view.md, "Showing a
 * card on the other device"): whether a phone or iPad is paired, whether the
 * first mate answers `inf:cards:send-forward`, the check that shows for two
 * seconds after a card went, and the refusal that stays on the card.
 */
export type CardSendState = {
  phonePaired: boolean;
  homeLists: boolean;
  /** The card just sent, until its check goes. */
  sent: string | null;
  /** The words of the newest refusal and the card it stays on. */
  refused: { cardId: string; words: string } | null;
};

/** How long the check labelled On your phone shows after a press. */
export const SENT_CHECK_MS = 2000;

let state: CardSendState = { phonePaired: false, homeLists: false, sent: null, refused: null };
const listeners = new Set<() => void>();
let sentTimer: ReturnType<typeof setTimeout> | undefined;

function set(next: Partial<CardSendState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export function cardSendState(): CardSendState {
  return state;
}

export function useCardSend(): CardSendState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
}

/** Whether Show on phone can be offered now: a phone is paired and the first mate lists the change. */
export function canShowOnPhone(s: Pick<CardSendState, "phonePaired" | "homeLists">): boolean {
  return s.phonePaired && s.homeLists;
}

/** Why a card was not sent, in the words a person reads. */
export function refusalWords(refusal: SendForwardRefusal): string {
  if (refusal === "no-phone") return m.uiCardSendNoPhone();
  return refusal === "out-of-reach" ? m.uiCardSendOutOfReach() : m.uiCardSendNotOpen();
}

/**
 * Sends the card to the front of the paired phones; the answer shows as a
 * check for `SENT_CHECK_MS`, or stays on the card as the refusal's words.
 */
export async function showOnPhone(cardId: string): Promise<void> {
  set({ refused: null });
  let words: string | null = null;
  try {
    const answer = await window.infinitary.cards.sendForward(cardId, "phone");
    if ("refusal" in answer) words = refusalWords(answer.refusal);
    // No push went out and no phone is in reach (every phone waits out the relay's back-off): nothing was sent.
    else if (answer.phones === 0) words = m.uiCardSendFailed();
  } catch {
    words = m.uiCardSendFailed();
  }
  if (words !== null) {
    set({ sent: null, refused: { cardId, words } });
    return;
  }
  clearTimeout(sentTimer);
  set({ sent: cardId });
  sentTimer = setTimeout(() => set({ sent: null }), SENT_CHECK_MS);
}

/**
 * Keeps the pairing and the first mate's change current, from the window's start. A first mate that cannot be
 * asked yet, such as a Mac out of reach, is asked again at the next device change until it answers; one that
 * answers without the change keeps the button away.
 */
export function startCardSend(): void {
  let asked = false;
  const readHome = () => {
    if (asked) return;
    asked = true;
    void window.infinitary.app.healthcheck().then(
      (home) => set({ homeLists: home.changes?.includes(CARD_SEND_FORWARD) ?? false }),
      () => {
        asked = false;
      },
    );
  };
  const readDevices = (
    devices: readonly { system?: Parameters<typeof isPhone>[0]["system"] }[],
  ) => {
    set({ phonePaired: devices.some((device) => isPhone(device)) });
    readHome();
  };
  window.infinitary.devices.onDevices(readDevices);
  void window.infinitary.devices.list().then(readDevices, () => undefined);
  readHome();
}

/** Forgets everything; tests start from here. */
export function resetCardSend(): void {
  clearTimeout(sentTimer);
  state = { phonePaired: false, homeLists: false, sent: null, refused: null };
}
