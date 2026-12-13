import type { CardAction } from "@shared/cards";
import { connectorNow } from "../askedFromTheCommand";
import type { TaskRecord } from "../storage/taskRecords";
import type { TaskDeliveries } from "../tasks/taskDeliveries";
import {
  ConnectorGrantRefused,
  ConnectorWindowOnly,
  consentKindsOf,
  windowOnlyReason,
} from "./grants";

/**
 * A connected service presses a consent only on its named grant, and never a
 * window-only button (docs/connector.md, "Consents"). The card's lookups are
 * read only for a service's press from the chrome, so they cost nothing else.
 */
export function connectorCardGate(
  card: { id: string; taskId?: string; author?: string; offerId?: string },
  chosen: CardAction,
  actionId: string,
  source: "chrome" | "frame",
  associated: TaskRecord | undefined,
  delivery: Pick<TaskDeliveries, "allowanceOffer">,
): void {
  const service = connectorNow();
  if (!service) return;
  const windowOnly = windowOnlyReason(chosen);
  if (windowOnly) throw new ConnectorWindowOnly(service.service, card.id, windowOnly);
  if (source !== "chrome") return;
  const facts = {
    allowsMarked:
      card.taskId !== undefined &&
      card.author === "crewmate" &&
      delivery.allowanceOffer(card.taskId, card.id, card.offerId, actionId) !== undefined,
    validationRow:
      associated?.delivery?.liveValidation?.permissions.some(
        (item) => item.state === "requested" && item.decision?.card === card.id,
      ) === true,
    stepCard: Boolean(card.taskId && associated?.delivery?.captainAction),
  };
  const missing = consentKindsOf(chosen, facts).find((kind) => !service.holds(kind));
  if (missing)
    throw new ConnectorGrantRefused(service.service, missing, card.id, actionId, chosen.label);
}
