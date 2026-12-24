import type { CardAction } from "@shared/cards";
import { type ConsentKind, OWN_CHOICE_KINDS } from "@shared/connector";
import { KIND_WORDS } from "@shared/connectorWords";
import {
  FSEVENTSD_AUTO_OFF_OP,
  FSEVENTSD_AUTO_RESTART_OP,
  FSEVENTSD_RESTART_OP,
  type HOST_OPS,
} from "@shared/hostOps";
import { SERVED_LOCALE } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";

/**
 * Which consents a card's button asks for (docs/connector.md, "Consents"):
 * read from the button's typed effect and flags, never from its words. A
 * connected service presses it only when the captain ticked that kind for it.
 * A button can ask for several at once (a danger Merge, a step card's
 * Decline), and the service holds every one or none is pressed. An empty
 * list is an ordinary choice.
 */
export function consentKindsOf(
  action: Pick<CardAction, "effect" | "danger" | "variant">,
  facts: { allowsMarked: boolean; validationRow: boolean; stepCard: boolean },
): ConsentKind[] {
  const effect = action.effect;
  const kinds: ConsentKind[] = [];
  if (effect?.kind === "merge") kinds.push("merge");
  if (effect?.kind === "settle") kinds.push("discard");
  if (effect?.kind === "request_write") {
    kinds.push(effect.integration !== undefined ? "integration" : "request_write");
    // Yes, and make it standing sets a rule for later writes, not one write.
    if (effect.standing !== undefined) kinds.push("standing");
  }
  if (effect?.kind === "open") kinds.push(effect.target === "browser" ? "browser" : "app");
  const place = effect?.kind === "host" ? hostOpPlace(effect.op) : "ordinary";
  if (isPlaceConsent(place)) kinds.push(place);
  if (
    facts.stepCard ||
    (effect?.kind === "host" &&
      (effect.op === "confirm-required-action" || effect.op === "defer-required-action"))
  )
    kinds.push("required_action");
  if (facts.validationRow) kinds.push("validation");
  if (facts.allowsMarked) kinds.push("allows");
  if (action.danger === true || action.variant === "danger") kinds.push("danger");
  return kinds;
}

/** The consents that answer for a host operation by what it does. */
const PLACE_CONSENTS = [
  "app",
  "secrets",
  "connector",
  ...OWN_CHOICE_KINDS,
] as const satisfies readonly ConsentKind[];
type PlaceConsent = (typeof PLACE_CONSENTS)[number];

function isPlaceConsent(place: string): place is PlaceConsent {
  return (PLACE_CONSENTS as readonly string[]).includes(place);
}

/**
 * What a card's host operation means to a connected service. `ordinary` ops
 * only steer a task or answer a retry. A consent's name is the one the press
 * needs: `spend` decides what the app may spend, `account` which sign-in it
 * works with, `install` adds a panel or updates a computer, `stop` ends
 * started work, `app` is any other choice that reaches further or opens
 * something on the captain's screen, `secrets` answers a Secrets approval, and
 * `connector` sets what another program may do, so a service holding it can
 * open any grant. `typed`, `password` and `terminal` need the person at a computer, so no
 * grant covers them. A new op must be placed here, or the types refuse it.
 */
const HOST_OP_PLACE: Record<
  (typeof HOST_OPS)[number],
  "ordinary" | PlaceConsent | WindowOnlyReason
> = {
  // An administrator prompt opens only where it was pressed (docs/fseventsd.md).
  [FSEVENTSD_RESTART_OP]: "password",
  [FSEVENTSD_AUTO_RESTART_OP]: "password",
  [FSEVENTSD_AUTO_OFF_OP]: "password",
  "restore-account": "account",
  "use-setup-token": "account",
  "mint-setup-token": "account",
  "move-flagship": "app",
  "retry-firstmate": "ordinary",
  "try-again": "ordinary",
  "keep-going-on-credits": "spend",
  "use-saved-reset": "spend",
  "use-saved-resets": "spend",
  "add-plugin": "install",
  "decline-plugin": "ordinary",
  "apply-project-change": "app",
  "decline-project-change": "ordinary",
  "plan-queue": "ordinary",
  "keep-delivery": "ordinary",
  "add-project": "app",
  "decline-project": "ordinary",
  "continue-task": "ordinary",
  "backlog-task": "ordinary",
  "move-task": "app",
  // Stay decides what the app spends.
  "decline-move-back": "spend",
  // Keep waiting or Not now on an app-raised offer spends and switches nothing.
  "decline-offer": "ordinary",
  "switch-claude-account": "account",
  "spent-start-answer": "spend",
  "stop-task": "stop",
  "start-task": "ordinary",
  "ask-again": "ordinary",
  "confirm-required-action": "ordinary",
  "defer-required-action": "ordinary",
  "allow-cost": "spend",
  "lift-cost-limit": "spend",
  "stop-at-cost": "ordinary",
  "secrets-decision": "secrets",
  // Both ride a request of their own with what the window's fields hold, never a card choice (docs/secrets.md).
  "secrets-keep": "typed",
  "secrets-bring": "typed",
  "turn-on-event-screen": "app",
  // Its rows' own consents are asked too (`cardGate.ts`).
  "answer-run-card": "app",
  "connector-allow": "connector",
  "connector-decline": "connector",
  // It updates a computer, which restarts its crew's work.
  "update-computer": "install",
  // It opens a terminal only for a window in front of a computer the step names (docs/required-actions.md).
  "run-terminal-step": "terminal",
  "open-card-page": "app",
  "end-card-page": "app",
};

/** An op this build does not know, as on a card a newer build kept, reads as the app's own choice. */
function hostOpPlace(op: string): (typeof HOST_OP_PLACE)[keyof typeof HOST_OP_PLACE] {
  return HOST_OP_PLACE[op as keyof typeof HOST_OP_PLACE] ?? "app";
}

/**
 * The consent a program lacks to stop a task's started work or to drop the
 * task, or undefined when it may. `danger` opened both before `stop` was a
 * consent of its own, so a program that holds it still stops one.
 */
export function lacksToEnd(
  what: "stop" | "drop",
  holds: (kind: ConsentKind) => boolean,
): ConsentKind | undefined {
  if (holds("danger")) return undefined;
  if (what === "drop") return "danger";
  return holds("stop") ? undefined : "stop";
}

/**
 * Why a button needs the person at a computer, which its refusal tells the
 * program: `typed` for a Secrets button that goes with what was typed or
 * ticked in the window's own fields, and `password` for one that opens an
 * administrator's password prompt, and `terminal` for a step's Run in
 * Terminal, which opens only where the captain sits. A press without one does
 * nothing, so these are the only buttons no grant opens.
 */
export type WindowOnlyReason = "typed" | "password" | "terminal";

export function windowOnlyReason(action: Pick<CardAction, "effect">): WindowOnlyReason | undefined {
  if (action.effect?.kind !== "host") return undefined;
  const place = hostOpPlace(action.effect.op);
  return place === "typed" || place === "password" || place === "terminal" ? place : undefined;
}

/**
 * The host operations that leave their work to a page the window opens
 * (`HostOps.runHostOp`): a saved reset needs it only when Codex must sign in
 * first, which is not known until the press runs.
 */
const OPENS_PAGE: ReadonlySet<string> = new Set<(typeof HOST_OPS)[number]>([
  "restore-account",
  "mint-setup-token",
  "use-saved-reset",
  "use-saved-resets",
  "open-card-page",
]);

/**
 * Whether a press does its work through a page Infinitary's window opens, so
 * with no window there to open it the press would only close the card. A
 * task's browser passes to the captain without the window, which only shows it.
 */
export function needsWindow(action: Pick<CardAction, "effect">): boolean {
  if (action.effect?.kind === "open") return action.effect.target !== "browser";
  return action.effect?.kind === "host" && OPENS_PAGE.has(action.effect.op);
}

// i18n-exempt: the refusal goes back to the connected program in English
const WINDOW_ONLY_WHY: Record<WindowOnlyReason, string> = {
  typed:
    "it goes to Secrets with what the captain types or ticks in the window's own fields, which no choice carries",
  password:
    "it asks for an administrator's password on that computer, so the captain presses it there",
  terminal:
    "it opens a terminal on a computer the step names, only in a window in front of it, so the captain presses it there",
};

/** A service pressed a button that needs the person at a computer. */
export class ConnectorWindowOnly extends Error {
  constructor(
    readonly service: string,
    readonly card: string,
    reason: WindowOnlyReason,
  ) {
    // i18n-exempt: the refusal goes back to the connected program in English
    super(`${service} cannot press that button on ${card}: ${WINDOW_ONLY_WHY[reason]}.`);
  }
}

// The refusal is English whatever language the app speaks, so its lists are too.
const any = (words: readonly string[]) =>
  new Intl.ListFormat(SERVED_LOCALE, { type: "disjunction" }).format(words);
const all = (words: readonly string[]) =>
  new Intl.ListFormat(SERVED_LOCALE, { type: "conjunction" }).format(words);

/**
 * Why no program is an admin now, for a program or a terminal: the captain's
 * switch is off, named as Settings shows it so they find it there.
 */
export const adminsOffWords = () =>
  // i18n-exempt: answered to the connected program or the terminal in English
  `"${m.settingsConnectorAdmins()}" is off in Settings, Integrations`;

/**
 * What the refusal tells the program about asking the captain. `admins-off`
 * is a press that needs the `connector` consent while the captain's switch is
 * off: no card can give it, so none is raised.
 */
export type RefusalAsk = "asks" | "answered" | "off" | "limited" | "admins-off";

/** A press the service's grants do not cover: kept as its pick, never run, and asked of the captain on a card. */
export class ConnectorGrantRefused extends Error {
  constructor(
    readonly service: string,
    /** Every consent the press asks for and the service lacks, at least one. */
    readonly lacks: readonly [ConsentKind, ...ConsentKind[]],
    readonly card: string,
    readonly action: string,
    readonly label: string,
    /** A service limited to one project holds no consent until the limit is lifted. */
    readonly limited = false,
    /** True for a refusal that raises no card, so its words promise none. */
    readonly quiet = false,
    /** The card's title, which the captain reads beside the button; absent for a task's button. */
    readonly cardTitle?: string,
    /** The `connector` consent counts for no service while the captain's switch is off. */
    readonly adminsOff = false,
  ) {
    super(
      ConnectorGrantRefused.words(
        { service, lacks, card, action, limited },
        limited
          ? "limited"
          : adminsOff && lacks.includes("connector")
            ? "admins-off"
            : quiet
              ? "off"
              : "asks",
      ),
    );
  }

  /** The refusal's words, which promise a card only when one is raised. */
  static words(
    refused: Pick<ConnectorGrantRefused, "service" | "lacks" | "card" | "action" | "limited">,
    ask: RefusalAsk,
  ): string {
    const { service, lacks, card, action } = refused;
    const ticks = all(lacks.map((kind) => `"${KIND_WORDS[kind]()}"`));
    const how = {
      // i18n-exempt: the refusal goes back to the connected program in English
      limited: `${service} is limited to one project there, and a limited program holds no consent.`,
      // i18n-exempt: the refusal goes back to the connected program in English
      off: `To let ${service} press such a button itself, tick ${ticks} for it there.`,
      // i18n-exempt: the refusal goes back to the connected program in English
      answered: `The captain answered Not now to this press, so it asks no more. They can still tick ${ticks} for ${service} there, in Settings, Integrations.`,
      // i18n-exempt: the refusal goes back to the connected program in English
      asks: `Pressing it asks the captain on a card, and the press is not repeated: press again once they have allowed it. They can also tick ${ticks} for it there, in Settings, Integrations.`,
      // i18n-exempt: the refusal goes back to the connected program in English
      "admins-off": `To let ${service} press such a button itself, the captain turns that on there, with ${ticks} ticked for it.`,
    }[ask];
    const why =
      ask === "admins-off"
        ? // i18n-exempt: the refusal goes back to the connected program in English
          `${adminsOffWords()} and no program allows or refuses another`
        : // i18n-exempt: the refusal goes back to the connected program in English
          `${service} holds no ${any(lacks)} grant`;
    // i18n-exempt: the refusal goes back to the connected program in English
    return `${why}, so ${action} on ${card} was not pressed. The pick is kept in Settings, Integrations, for the captain's own click. ${how}`;
  }
}

/** A client's press on a card outside its one project: nothing runs and nothing is kept. */
export class ConnectorOutOfScope extends Error {
  constructor(
    readonly service: string,
    readonly card: string,
  ) {
    // i18n-exempt: the refusal goes back to the connected program in English
    super(`${service} is limited to one project and ${card} is not one of its cards.`);
  }
}
