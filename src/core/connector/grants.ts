import type { CardAction } from "@shared/cards";
import type { ConsentKind } from "@shared/connector";
import {
  FSEVENTSD_AUTO_OFF_OP,
  FSEVENTSD_AUTO_RESTART_OP,
  FSEVENTSD_RESTART_OP,
  type HOST_OPS,
} from "@shared/hostOps";
import { TERMINAL_STEP_OP } from "@shared/terminalStep";

/**
 * Which consent a card's button asks for (docs/connector.md, "Consents"):
 * read from the button's typed effect and flags, never from its words. A
 * connected service presses it only when the captain named that kind on its
 * connect card. A button can ask for several at once (a danger Merge, a
 * step card's Decline), and the service holds every one or none is pressed.
 * An empty list is an ordinary choice.
 */
export function consentKindsOf(
  action: Pick<CardAction, "effect" | "danger" | "variant">,
  facts: { allowsMarked: boolean; validationRow: boolean; stepCard: boolean },
): ConsentKind[] {
  const effect = action.effect;
  const kinds: ConsentKind[] = [];
  if (effect?.kind === "merge") kinds.push("merge");
  if (effect?.kind === "settle") kinds.push("discard");
  if (effect?.kind === "request_write")
    kinds.push(effect.integration !== undefined ? "integration" : "request_write");
  if (effect?.kind === "open" && effect.target === "browser") kinds.push("browser");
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

/**
 * What a card's host operation means to a connected service. `ordinary` ops
 * only steer a task or answer a retry; every other op changes what the app
 * may spend, install, reach, keep secret or who may use it, so no grant
 * covers it and only the captain's window presses it. A new op must be
 * placed here, or the types refuse it.
 */
const HOST_OP_PLACE: Record<(typeof HOST_OPS)[number], "ordinary" | "window"> = {
  [FSEVENTSD_RESTART_OP]: "window",
  [FSEVENTSD_AUTO_RESTART_OP]: "window",
  [FSEVENTSD_AUTO_OFF_OP]: "window",
  "restore-account": "window",
  // The choice has a token file placed for the account, which a service never asks for.
  "use-setup-token": "window",
  // The choice starts a mint on a computer with the captain's own sign-in code, which a service never gives.
  "mint-setup-token": "window",
  "move-flagship": "window",
  "retry-firstmate": "ordinary",
  "try-again": "ordinary",
  "keep-going-on-credits": "window",
  "use-saved-reset": "window",
  "use-saved-resets": "window",
  "add-plugin": "window",
  "decline-plugin": "ordinary",
  "apply-project-change": "window",
  "decline-project-change": "ordinary",
  "plan-queue": "ordinary",
  "keep-delivery": "ordinary",
  "add-project": "window",
  "decline-project": "ordinary",
  "continue-task": "ordinary",
  "backlog-task": "ordinary",
  "move-task": "window",
  // Stay decides what the app spends, so only the captain's window presses it.
  "decline-move-back": "window",
  // Keep waiting or Not now on an app-raised offer spends and switches nothing.
  "decline-offer": "ordinary",
  "switch-claude-account": "window",
  "spent-start-answer": "window",
  "stop-task": "window",
  "start-task": "ordinary",
  "ask-again": "ordinary",
  "confirm-required-action": "ordinary",
  "defer-required-action": "ordinary",
  "allow-cost": "window",
  "lift-cost-limit": "window",
  "stop-at-cost": "ordinary",
  "secrets-decision": "window",
  "secrets-keep": "window",
  "turn-on-event-screen": "window",
  "secrets-bring": "window",
  "answer-run-card": "window",
  "connector-allow": "window",
  "connector-decline": "window",
  // A step's Run in Terminal runs its command on one of the captain's computers.
  [TERMINAL_STEP_OP]: "window",
  // It updates a computer, which restarts its crew's work: the captain's own press.
  "update-computer": "window",
  // Opening hands the captain's own device the page's key, and ending closes it: the window's alone.
  "open-card-page": "window",
  "end-card-page": "window",
};

/**
 * Why a button is only the captain's window's to press, which its refusal
 * tells the program: `sets` for the connect card's own buttons, which set the
 * grants, and the host operations that spend, install, reach or keep a
 * secret; `standing` for a standing write; `screen` for a button that opens a
 * window screen. A grant a service held could not cover them, or a service
 * with none could give every kind, merge included, to another.
 */
export type WindowOnlyReason = "sets" | "standing" | "screen";

export function windowOnlyReason(action: Pick<CardAction, "effect">): WindowOnlyReason | undefined {
  const effect = action.effect;
  // Yes, and make it standing sets a rule for later writes, not one write.
  if (effect?.kind === "request_write")
    return effect.standing !== undefined ? "standing" : undefined;
  // An open button hands the captain a window screen; for a service it would
  // close the card with nothing opened. Only the browser's is a consent.
  if (effect?.kind === "open") return effect.target !== "browser" ? "screen" : undefined;
  if (effect?.kind !== "host") return undefined;
  return HOST_OP_PLACE[effect.op as keyof typeof HOST_OP_PLACE] !== "ordinary" ? "sets" : undefined;
}

export function isWindowOnlyButton(action: Pick<CardAction, "effect">): boolean {
  return windowOnlyReason(action) !== undefined;
}

// i18n-exempt: the refusal goes back to the connected program in English
const WINDOW_ONLY_WHY: Record<WindowOnlyReason, string> = {
  sets: "it sets what a service may do, spend or keep secret, which is the captain's to answer in the window",
  standing:
    "it makes the captain's yes standing for later writes, not one write, which is the captain's to answer in the window",
  screen:
    "it opens a window screen only the captain opens, so a program's press would close the card with nothing opened",
};

/** A service pressed a button only the captain's window may press. */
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

/** A press the service's grants do not cover: kept as its pick, never run. */
export class ConnectorGrantRefused extends Error {
  constructor(
    readonly service: string,
    readonly kind: ConsentKind,
    readonly card: string,
    readonly action: string,
    readonly label: string,
  ) {
    // i18n-exempt: the refusal goes back to the connected program in English
    super(
      `${service} holds no ${kind} grant, so ${action} on ${card} was not pressed. The pick is kept in Settings, Integrations, for your own click.`,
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
