import type { Card, CardAction } from "@shared/cards";
import { type ConsentKind, PRESS_CARD_PREFIX } from "@shared/connector";
import { connectorNow } from "../askedFromTheCommand";
import { associatedTaskOf } from "../orchestrator/reviewCard";
import { decliningAction, parseRunCardArg, type RunCards } from "../orchestrator/runCards";
import type { TaskRecord } from "../storage/taskRecords";
import type { TaskService } from "../tasks/taskService";
import {
  ConnectorGrantRefused,
  ConnectorOutOfScope,
  ConnectorWindowOnly,
  consentKindsOf,
  type WindowOnlyReason,
  windowOnlyReason,
} from "./grants";

/** The record the gate reads a button's consents from, as the crew's core holds it. */
export type GateRecord = {
  cards: { shown(id: string): Card | undefined; runs: Pick<RunCards, "answerable"> };
  options: { tasks: TaskService };
};

/** What keeps the asking service from pressing a button; neither field for one it can press. */
export type Hold = { windowOnly?: WindowOnlyReason; lacks?: ConsentKind[] };

/** Each button of a card the asking service cannot press now, by its id. */
export type CardHolds = ReadonlyMap<string, Hold>;

/** Every consent a press asks for: the button's own, and for a run card those of the rows it answers. */
function consentsAsked(
  core: GateRecord,
  card: Card,
  action: CardAction,
  associated: TaskRecord | undefined,
): ConsentKind[] {
  const { delivery } = core.options.tasks;
  const own = consentKindsOf(action, {
    allowsMarked:
      card.taskId !== undefined &&
      card.author === "crewmate" &&
      delivery.allowanceOffer(card.taskId, card.id, card.offerId, action.id) !== undefined,
    validationRow:
      associated?.delivery?.liveValidation?.permissions.some(
        (item) => item.state === "requested" && item.decision?.card === card.id,
      ) === true,
    stepCard: Boolean(card.taskId && associated?.delivery?.captainAction),
  });
  return [...new Set([...own, ...rowsOf(core, card, action)])];
}

/**
 * The consents a run card's button asks for through its rows. A row's refusal
 * would leave it open with only a log line, so the whole press is refused
 * first. Which of a row's buttons a Send my picks presses is not known when
 * the card is read, so every one of them counts.
 */
function rowsOf(core: GateRecord, card: Card, action: CardAction): ConsentKind[] {
  if (action.effect?.kind !== "host" || action.effect.op !== "answer-run-card") return [];
  const run = parseRunCardArg(action.effect.arg);
  if (!run) return [];
  return core.cards.runs.answerable(run.ruleId, card.offerId ?? "").flatMap(({ row }) => {
    const declines = decliningAction(row.card);
    const pressed = run.answer === "send" ? row.card.actions : declines ? [declines] : [];
    return pressed.flatMap((one) => consentsAsked(core, row.card, one, row.task));
  });
}

/** The one reading `connectorCardGate` refuses by and `cardHolds` marks by, so the two cannot disagree. */
function holdOn(
  core: GateRecord,
  card: Card,
  action: CardAction,
  associated: TaskRecord | undefined,
  holds: (kind: ConsentKind) => boolean,
): Hold {
  const windowOnly = windowOnlyReason(action);
  if (windowOnly) return { windowOnly };
  const lacks = consentsAsked(core, card, action, associated).filter((kind) => !holds(kind));
  return lacks.length > 0 ? { lacks } : {};
}

/**
 * A connected service presses a consent only on its named grant, and never a
 * button that needs the person at a computer (docs/connector.md, "Consents").
 * A client limited to one project presses only cards of that project's tasks,
 * and holds no consent ("A client of one project"). The card's lookups are
 * read only for a service's press from the chrome, so they cost nothing else.
 */
export function connectorCardGate(
  core: GateRecord,
  card: Card,
  chosen: CardAction,
  source: "chrome" | "frame",
  associated: TaskRecord | undefined,
): void {
  const service = connectorNow();
  if (!service) return;
  if (service.project !== undefined && associated?.projectId !== service.project)
    throw new ConnectorOutOfScope(service.service, card.id);
  const { windowOnly, lacks } = holdOn(core, card, chosen, associated, service.holds);
  if (windowOnly) throw new ConnectorWindowOnly(service.service, card.id, windowOnly);
  const [first, ...others] = lacks ?? [];
  if (source === "chrome" && first)
    throw new ConnectorGrantRefused(
      service.service,
      [first, ...others],
      card.id,
      chosen.id,
      chosen.label,
      service.project !== undefined,
      false,
      card.title,
    );
}

/** The buttons of an open card the asking service cannot press now, and why, as a read marks them. */
export function cardHolds(core: GateRecord, cardId: string): CardHolds {
  const service = connectorNow();
  const card = service && core.cards.shown(cardId);
  if (!card) return new Map();
  const associated = associatedTaskOf(card, core.options.tasks).associated;
  return new Map(
    card.actions
      .map((one) => [one.id, holdOn(core, card, one, associated, service.holds)] as const)
      .filter(([, hold]) => hold.windowOnly || hold.lacks),
  );
}

/** A press card's id, which a refused press raises and a later one draws again (docs/connector.md, "Asking when a press is refused"). */
export const isPressCard = (id: string) => id.startsWith(PRESS_CARD_PREFIX);

/**
 * A press card's button whose ask a newer refusal replaced or an answer ended.
 * A click on it, from a window or a phone alike, answers nothing and the card
 * stays up as it is now. A button the card no longer offers is refused the same
 * way by its id, which carries the ask.
 */
export function answersOlderAsk(chosen: CardAction, fresh: (arg: string) => boolean): boolean {
  const { effect } = chosen;
  return (
    effect?.kind === "host" &&
    (effect.op === "connector-allow" || effect.op === "connector-decline") &&
    effect.arg !== undefined &&
    !fresh(effect.arg)
  );
}
