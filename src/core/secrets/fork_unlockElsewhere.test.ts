import type { Card } from "@shared/cards";
import { SECRET_BRING_CARD_WORDS } from "@shared/secretBring";
import { SECRET_ASK_CARD_WORDS, SECRETS_KEYRING_WORDS } from "@shared/secrets";
import { describe, expect, it } from "vitest";
import { disposableCustody } from "../../../tests/helpers/disposableCustody";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { asAView, asAWebPage } from "../askedFromAView";
import { asTheCommand, asTheConnector } from "../askedFromTheCommand";
import { onTheWords, type PressWords } from "../askedOnWords";
import { hostEnv } from "../hostEnv";
import { type SecretBringRequest, SecretBrings } from "./bring";
import { ProtectedSecrets } from "./protected";
import { SecretsSettings } from "./settings";

// Intent: SCR-3361 (the fork's error log sweep, Dec 28): Unlock pressed on a
// bring card away from the first mate's Mac started the Keychain's dialog on
// that Mac's screen, where nobody answered it, and every custody call waited
// behind it for two hours. A press from a paired computer's window, a paired
// phone or a web view page runs no prompt, nor does one on the captain's words
// typed on another computer or a phone, or by the command or a connected
// program (the review of this change); the home's own window still does.
// A page's marker holds only where the core answers the page directly
// (docs/web-view.md); a windowed home sees a page's press as its window's.
// The controller, the bring and the store are real over disposable custody;
// the press runs as the connection and the web view run a request.
const HOME = "Studio";
/** The words a first mate's press cites, as the host builds them from the record. */
const WORDS: PressWords = { from: "turn", screen: "the window" };
type Raised = Omit<Card, "author" | "priority" | "status" | "createdAt">;

const bring: SecretBringRequest = {
  id: "staging",
  reason: "Move the staging keys out of Automic Vault",
  from: {
    tool: "Automic Vault",
    source: { run: ["/usr/bin/env"] },
    reads: "env0",
    secrets: [{ name: "TOKEN", place: "Staging" }],
  },
};

function lockedHome() {
  const custody = disposableCustody();
  custody.state = "locked";
  const dir = scratchDir("fork-unlock-elsewhere-");
  const cards: Raised[] = [];
  let prompts = 0;
  const settings = new SecretsSettings({
    open: (initialize) =>
      ProtectedSecrets.open({
        dir,
        custody,
        initialize,
        environment: () => ({}),
        authentication: { available: async () => true, confirm: async () => true },
      }),
    // The store's prompt, answered at once by someone at the home's screen.
    unlock: async () => {
      prompts += 1;
      custody.state = "open";
      return "opened";
    },
    raise: (card) => {
      cards.push(card);
    },
    withdraw: () => {},
    changed: () => {},
  });
  const brings = new SecretBrings({
    owner: async (initialize) => {
      const owner = await settings.readyFresh(initialize);
      return owner === "opening" ? owner : owner?.protected;
    },
    unlock: () => settings.unlockStorage(),
    homeName: () => HOME,
    offered: true,
    environment: () => hostEnv({}),
    raise: (card) => {
      cards.push(card);
    },
    withdraw: () => {},
    changed: () => {},
    brought: () => {},
    taskOpen: () => true,
  });
  const shown = () => cards.at(-1);
  const pressUnlock = () => {
    const effect = shown()?.actions.find(
      (action) => action.label === SECRET_ASK_CARD_WORDS.unlock,
    )?.effect;
    if (effect?.kind !== "host" || !effect.arg) throw new Error("The card offers no Unlock.");
    return brings.decide(effect.arg);
  };
  return { brings, cards, shown, pressUnlock, prompts: () => prompts };
}

describe("Unlock on a bring card while Secrets is locked", () => {
  const elsewhere: [string, (press: () => Promise<void>) => Promise<void>][] = [
    ["a paired computer's window", (press) => asAView(press, { view: "laptop-device" })],
    ["a paired phone", (press) => asAView(press, { view: "iphone-device" })],
    ["a web view page the core answers directly", (press) => asAWebPage(press)],
    [
      "the captain's words typed on another computer",
      (press) => onTheWords(WORDS, { name: "Laptop", deviceId: "laptop-device" }, press),
    ],
    [
      "the captain's words typed on a phone",
      (press) => onTheWords(WORDS, { name: "iPhone", phone: true }, press),
    ],
    ["the captain's command", (press) => asTheCommand(press)],
    ["a connected program", (press) => asTheConnector("Claude", () => true, press)],
  ];

  it.each(elsewhere)(
    "pressed from %s shows no prompt, and the card keeps Unlock and names the home's screen",
    async (_from, from) => {
      const home = lockedHome();
      await home.brings.commandFor("task-a").bring(bring);
      const before = home.shown();
      expect(before?.actions.map((action) => action.label)).toEqual([
        SECRET_BRING_CARD_WORDS.dontBring,
        SECRET_ASK_CARD_WORDS.unlock,
      ]);
      await from(home.pressUnlock);
      expect(home.prompts()).toBe(0);
      const after = home.shown();
      expect(after?.id).toBe(before?.id);
      expect(after?.actions.map((action) => action.label)).toEqual([
        SECRET_BRING_CARD_WORDS.dontBring,
        SECRET_ASK_CARD_WORDS.unlock,
      ]);
      expect(after?.body).toContain(SECRETS_KEYRING_WORDS.screenThere(HOME));
      // Fresh passes: the press was answered, and the next Unlock is a new one.
      expect(after?.actions.map((action) => action.id)).not.toEqual(
        before?.actions.map((action) => action.id),
      );
    },
  );

  const here: [string, (press: () => Promise<void>) => Promise<void>][] = [
    ["a click", (press) => press()],
    ["the captain's words typed there", (press) => onTheWords(WORDS, { name: HOME }, press)],
  ];

  it.each(here)(
    "pressed in the home's own window by %s after a press elsewhere runs the prompt once and offers Bring",
    async (_how, how) => {
      const home = lockedHome();
      await home.brings.commandFor("task-a").bring(bring);
      await asAWebPage(home.pressUnlock);
      await how(home.pressUnlock);
      expect(home.prompts()).toBe(1);
      expect(home.shown()?.actions.map((action) => action.label)).toEqual([
        SECRET_BRING_CARD_WORDS.dontBring,
        SECRET_BRING_CARD_WORDS.bring,
      ]);
      expect(home.shown()?.body).not.toContain(SECRETS_KEYRING_WORDS.screenThere(HOME));
    },
  );
});
