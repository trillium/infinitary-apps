import type { CardAction } from "@shared/cards";
import type { ConsentKind } from "@shared/connector";
import { KIND_WORDS } from "@shared/connectorWords";
import {
  FSEVENTSD_AUTO_OFF_OP,
  FSEVENTSD_AUTO_RESTART_OP,
  FSEVENTSD_RESTART_OP,
  type HOST_OPS,
} from "@shared/hostOps";
import { SERVED_LOCALE } from "@shared/i18n/format";
import { TERMINAL_STEP_OP } from "@shared/terminalStep";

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
  if (place === "app" || place === "secrets" || place === "connector") kinds.push(place);
  if (
    facts.stepCard ||
    (effect?.kind === "host" &&
      (effect.op === "confirm-required-action" || effect.op === "defer-required-action"))
  )
    kinds.push("required_action");
  if (facts.validationRow) kinds.push("validation");
  if (facts.allowsMarked) kinds.push("allows");
  if (
    action.danger === true ||
    action.variant === "danger" ||
    // Stop task ends started work, as `task_button` stop does, which takes this grant.
    (effect?.kind === "host" && effect.op === "stop-task")
  )
    kinds.push("danger");
  return kinds;
}

/**
 * What a card's host operation means to a connected service. `ordinary` ops
 * only steer a task or answer a retry. `app`, `secrets` and `connector` name
 * the consent the press needs: `app` changes what the app may spend, install
 * or reach or opens something on the captain's screen, `secrets` answers a
 * Secrets approval, and `connector` sets what another program may do, so a
 * service holding it can open any grant. `typed`, `password` and `terminal`
 * need the person at a computer, so no grant covers them. A new op must be placed
 * here, or the types refuse it.
 */
const HOST_OP_PLACE: Record<
  (typeof HOST_OPS)[number],
  "ordinary" | "app" | "secrets" | "connector" | WindowOnlyReason
> = {
  // An administrator prompt opens only where it was pressed (docs/fseventsd.md).
  [FSEVENTSD_RESTART_OP]: "password",
  [FSEVENTSD_AUTO_RESTART_OP]: "password",
  [FSEVENTSD_AUTO_OFF_OP]: "password",
  "restore-account": "app",
  "use-setup-token": "app",
  "mint-setup-token": "app",
  "move-flagship": "app",
  "retry-firstmate": "ordinary",
  "try-again": "ordinary",
  "keep-going-on-credits": "app",
  "use-saved-reset": "app",
  "use-saved-resets": "app",
  "add-plugin": "app",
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
  "decline-move-back": "app",
  // Keep waiting or Not now on an app-raised offer spends and switches nothing.
  "decline-offer": "ordinary",
  "switch-claude-account": "app",
  "spent-start-answer": "app",
  "stop-task": "app",
  "start-task": "ordinary",
  "ask-again": "ordinary",
  "confirm-required-action": "ordinary",
  "defer-required-action": "ordinary",
  "allow-cost": "app",
  "lift-cost-limit": "app",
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
  // Only the captain's own press in the window starts it (`checkTerminalStep` in hostOps.ts).
  [TERMINAL_STEP_OP]: "terminal",
  // It updates a computer, which restarts its crew's work.
  "update-computer": "app",
  "open-card-page": "app",
  "end-card-page": "app",
};

/** An op this build does not know, as on a card a newer build kept, reads as the app's own choice. */
function hostOpPlace(op: string): (typeof HOST_OP_PLACE)[keyof typeof HOST_OP_PLACE] {
  return HOST_OP_PLACE[op as keyof typeof HOST_OP_PLACE] ?? "app";
}

/**
 * Why a button needs the person at a computer, which its refusal tells the
 * program: `typed` for a Secrets button that goes with what was typed or
 * ticked in the window's own fields, `password` for one that opens an
 * administrator's password prompt, and `terminal` for a step's Run in
 * Terminal, which runs its command in a terminal in front of the captain. A
 * press without one does nothing, so these are the only buttons no grant
 * opens.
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
    "it runs its command in a terminal on a computer the captain is in front of, which only the captain's own press in the window starts",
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

/** A press the service's grants do not cover: kept as its pick, never run. */
export class ConnectorGrantRefused extends Error {
  constructor(
    readonly service: string,
    /** Every consent the press asks for and the service lacks, at least one. */
    readonly lacks: readonly [ConsentKind, ...ConsentKind[]],
    readonly card: string,
    readonly action: string,
    readonly label: string,
    /** A service limited to one project holds no consent until the limit is lifted. */
    limited = false,
  ) {
    const allow = limited
      ? // i18n-exempt: the refusal goes back to the connected program in English
        `${service} is limited to one project there, and a limited program holds no consent.`
      : // i18n-exempt: the refusal goes back to the connected program in English
        `To let ${service} press such a button itself, tick ${all(lacks.map((kind) => `"${KIND_WORDS[kind]()}"`))} for it there.`;
    // i18n-exempt: the refusal goes back to the connected program in English
    super(
      `${service} holds no ${any(lacks)} grant, so ${action} on ${card} was not pressed. The pick is kept in Settings, Integrations, for your own click. ${allow}`,
    );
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
