import type { CardAction } from "@shared/cards";
import type { ConsentKind } from "@shared/connector";

/**
 * Which consent a card's button asks for (docs/connector.md, "Consents"):
 * read from the button's typed effect and flags, never from its words. A
 * connected service presses it only when the captain named that kind on its
 * connect card. `undefined` is an ordinary choice.
 */
export function consentKindOf(
  action: Pick<CardAction, "effect" | "danger" | "variant">,
  facts: { allowsMarked: boolean; validationRow: boolean },
): ConsentKind | undefined {
  const effect = action.effect;
  if (effect?.kind === "merge") return "merge";
  if (effect?.kind === "settle") return "discard";
  if (effect?.kind === "request_write")
    return effect.integration !== undefined ? "integration" : "request_write";
  if (effect?.kind === "open" && effect.target === "browser") return "browser";
  if (
    effect?.kind === "host" &&
    (effect.op === "confirm-required-action" || effect.op === "defer-required-action")
  )
    return "required_action";
  if (facts.validationRow) return "validation";
  if (facts.allowsMarked) return "allows";
  if (action.danger === true || action.variant === "danger") return "danger";
  return undefined;
}

/**
 * The connect card's own buttons: they set what a service may press, so only
 * the captain's window presses them. A grant a service held could not cover
 * them, or a service with none could give every kind, merge included, to
 * another.
 */
export function isConnectCardButton(action: Pick<CardAction, "effect">): boolean {
  const effect = action.effect;
  return (
    effect?.kind === "host" &&
    (effect.op === "connector-allow" || effect.op === "connector-decline")
  );
}

/** A service pressed a connect card button, which only the captain's window may press. */
export class ConnectorWindowOnly extends Error {
  constructor(
    readonly service: string,
    readonly card: string,
  ) {
    super(
      `${service} cannot answer the connect card ${card}: what a service may do is the captain's to set in the window.`,
    );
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
    super(
      `${service} holds no ${kind} grant, so ${action} on ${card} was not pressed. The pick is kept in Settings, Integrations, for your own click.`,
    );
  }
}
