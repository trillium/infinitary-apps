import type { CardAction } from "@shared/cards";
import { connectorNow } from "../askedFromTheCommand";
import {
  ConnectorGrantRefused,
  ConnectorWindowOnly,
  consentKindsOf,
  isWindowOnlyButton,
} from "./grants";

/**
 * A connected service presses a consent only on its named grant, and never a
 * window-only button (docs/connector.md, "Consents"). `facts` is read only for
 * a service's press from the chrome, so the card's lookups cost nothing else.
 */
export function connectorCardGate(
  card: { id: string },
  chosen: CardAction,
  actionId: string,
  source: "chrome" | "frame",
  facts: () => { allowsMarked: boolean; validationRow: boolean; stepCard: boolean },
): void {
  const service = connectorNow();
  if (!service) return;
  if (isWindowOnlyButton(chosen)) throw new ConnectorWindowOnly(service.service, card.id);
  if (source !== "chrome") return;
  const missing = consentKindsOf(chosen, facts()).find((kind) => !service.holds(kind));
  if (missing)
    throw new ConnectorGrantRefused(service.service, missing, card.id, actionId, chosen.label);
}
