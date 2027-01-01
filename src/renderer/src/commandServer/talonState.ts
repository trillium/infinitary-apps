import {
  cardVersion,
  pressCardButtonSchema,
  PRESS_CARD_BUTTON_REFUSALS as REFUSALS,
  type TalonState,
} from "@shared/cardButtonWords";
import type { WindowRunAnswer } from "@shared/windowRun";
import { cardReadyForCommands } from "../app/cardStage";
import { available, modalOpen } from "../app/focusRecovery";
import { typingTarget } from "../app/notTypingKeys";
import { pressForCommand } from "../app/pressInput";
import { listRests, shownEntry } from "../app/stack";
import { useShellStore } from "../app/store";
import { frameTyping, onFrameTypingChange } from "../app/typingMarkState";
import { CARD_BUTTONS } from "../cards/footerLift";
import { changesOff, isView } from "../devices/viewWords";
import { hatsView, onHatsChange } from "../hats/hatsState";
import { isCardOverlayPage } from "../overlay/overlayPage";
import { isWebViewPage } from "../webView/webViewPage";
import { cardButtonWordsView, onCardButtonWordsChange } from "./cardButtonWordsState";
import { bareHatView, onBareHatChange } from "./fork_bareHatState";

/** A footer button of the shown card as it is drawn: what Talon is told and what a said label presses. */
type FooterButton = {
  id: string;
  label: string;
  enabled: boolean;
  element: HTMLButtonElement;
};

/** The words a button shows: not its key, its link votes or a label put aside while it is pending. */
function shownLabel(button: Element): string {
  const words: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) words.push(node.textContent ?? "");
    else if (
      node instanceof Element &&
      !node.matches('[aria-hidden="true"], [data-button-key], [data-link-button-votes]')
    )
      for (const child of node.childNodes) walk(child);
  };
  walk(button);
  return words.join("").replace(/\s+/g, " ").trim();
}

function idOf(button: HTMLButtonElement): string | null {
  const action = button.dataset.cardActionId;
  if (action !== undefined) return action;
  // The app's own buttons carry no action id; the prefix keeps theirs apart from a card's.
  if (button.dataset.noteDone !== undefined) return "inf:note-done";
  if (button.dataset.answerDoneControl !== undefined) return "inf:answer-done";
  if (button.dataset.cardChat !== undefined) return "inf:chat";
  return null;
}

/** The shown card's id, version and footer buttons; null while no card can be pressed. */
function shownCardButtons(): { card: string; version: string; buttons: FooterButton[] } | null {
  const s = useShellStore.getState();
  // Nothing is told or pressed where the choice keys press nothing (`choiceRefusal`).
  if (s.view !== "home" || s.recording || s.commandSearchOpen || modalOpen()) return null;
  // The card behind a resting list stays ready, so it is left out by name.
  if (listRests(s)) return null;
  if (changesOff(s.thisMac) && isView(s.thisMac)) return null;
  const entry = shownEntry(s);
  if (!entry || !cardReadyForCommands(s, entry.id) || s.pendingCardActions[entry.id]) return null;
  const shown = `[data-card-layer] [data-stage-entry="shown"][data-stage-entry-id="${CSS.escape(entry.id)}"]`;
  const found = document.querySelectorAll<HTMLButtonElement>(
    `${shown} ${CARD_BUTTONS} button, ${shown} button[data-answer-done-control]`,
  );
  const buttons: FooterButton[] = [];
  for (const element of new Set(found)) {
    const id = idOf(element);
    const label = shownLabel(element);
    if (id === null || label === "") continue;
    const enabled = !element.disabled && element.getAttribute("aria-disabled") !== "true";
    // A button out of sight or reach is left out; one that is off stays, to be refused as off.
    if (enabled && !available(element)) continue;
    buttons.push({ id, label, enabled, element });
  }
  return { card: entry.id, version: cardVersion(entry), buttons };
}

function talonState(): TalonState {
  const on = cardButtonWordsView().settings.enabled;
  const shown = shownCardButtons();
  const active = document.activeElement;
  return {
    card: shown?.card ?? null,
    version: shown?.version ?? null,
    buttons: on
      ? (shown?.buttons ?? []).filter((b) => b.enabled).map(({ id, label }) => ({ id, label }))
      : [],
    // A browser page's caret is out of sight, so it counts as typing, as does a frame that has not said where its caret is.
    typing:
      active !== null &&
      (typingTarget(active) ||
        (active instanceof HTMLIFrameElement && frameTyping(active) !== false) ||
        active.closest("[data-browser-page]") !== null),
    cardButtonWords: on,
    bareHatClick: bareHatView().settings.enabled && hatsView().settings.enabled,
  };
}

/** How long a burst of changes settles before the window reports it, once. */
const SETTLE_MS = 50;

/** Tells the main process what Talon may say, whenever it changes (`talon-state.json`). */
export function followTalonState(): () => void {
  // Only the main window has a Talon door.
  if (isWebViewPage() || isCardOverlayPage()) return () => {};
  let told = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tell = () => {
    timer = undefined;
    const next = talonState();
    const text = JSON.stringify(next);
    if (text === told) return;
    told = text;
    void window.infinitary.keyboard.reportTalonState(next).catch(() => {
      told = "";
    });
  };
  const soon = () => {
    timer ??= setTimeout(tell, SETTLE_MS);
  };
  const stops = [
    useShellStore.subscribe(soon),
    onCardButtonWordsChange(soon),
    onBareHatChange(soon),
    onHatsChange(soon),
    onFrameTypingChange(soon),
  ];
  // The footer is read off the page, so what changes only there is heard from the page.
  const drawn = new MutationObserver(soon);
  drawn.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [
      "disabled",
      "aria-disabled",
      "aria-hidden",
      "hidden",
      "inert",
      "data-stage-entry",
      "data-stage-entry-id",
    ],
  });
  const heard = ["focusin", "focusout", "blur", "focus"] as const;
  for (const name of heard) window.addEventListener(name, soon);
  soon();
  return () => {
    for (const stop of stops) stop();
    drawn.disconnect();
    for (const name of heard) window.removeEventListener(name, soon);
    clearTimeout(timer);
  };
}

/**
 * Presses the button Talon heard said, as its choice key would, only while the
 * card and the version Talon was told are still the ones in front.
 */
export function pressSaidButton(args: readonly unknown[]): WindowRunAnswer {
  const refuse = (message: string): WindowRunAnswer => ({ ran: false, message });
  const asked = pressCardButtonSchema.safeParse(args[0]);
  if (!asked.success) return refuse(REFUSALS.unreadable);
  if (!cardButtonWordsView().settings.enabled) return refuse(REFUSALS.off);
  const shown = shownCardButtons();
  if (!shown) return refuse(REFUSALS.away);
  if (shown.card !== asked.data.card) return refuse(REFUSALS.otherCard);
  if (shown.version !== asked.data.version) return refuse(REFUSALS.changed);
  const button = shown.buttons.find((b) => b.id === asked.data.button);
  if (!button) return refuse(REFUSALS.missing);
  if (!button.enabled) return refuse(REFUSALS.disabled);
  const said = button.label.toLowerCase();
  if (shown.buttons.filter((b) => b.label.toLowerCase() === said).length > 1)
    return refuse(REFUSALS.shared);
  // A spoken press records no input (./pressInput), so the command named here is never kept.
  pressForCommand(button.element, "cards.choice-1", "voice");
  return { ran: true, message: "" };
}
