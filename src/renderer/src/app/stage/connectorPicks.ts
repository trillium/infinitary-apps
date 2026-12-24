import type { ConnectorServiceView } from "@shared/connector";
import type { IntegrationsView } from "@shared/integrations";
import { useSyncExternalStore } from "react";

/**
 * The presses connected services made that their grants did not cover
 * (docs/connector.md, "Grants"), read from the integrations view Settings
 * draws, so the card a service picked on shows which button it picked. One
 * read and one subscription serve every card on the stack.
 */

export type CardPick = { service: string; action: string; label: string };

const NONE: readonly CardPick[] = [];
let services: readonly ConnectorServiceView[] = [];
let started = false;
const listeners = new Set<() => void>();
const byCard = new Map<string, readonly CardPick[]>();

function take(view: IntegrationsView): void {
  services = view.connectors ?? [];
  byCard.clear();
  for (const listener of [...listeners]) listener();
}

function start(): void {
  if (started) return;
  const integrations = window.infinitary?.integrations;
  if (!integrations) return;
  started = true;
  void integrations
    .list()
    .then(take)
    // A home that answers no view draws no pick.
    .catch(() => {});
  integrations.onChange(take);
}

function subscribe(listener: () => void): () => void {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function picksOn(cardId: string): readonly CardPick[] {
  const kept = byCard.get(cardId);
  if (kept) return kept;
  const picks = services.flatMap((service) =>
    service.state === "connected"
      ? service.picks
          .filter((pick) => pick.card === cardId)
          .map((pick) => ({ service: service.name, action: pick.action, label: pick.label }))
      : [],
  );
  const found = picks.length > 0 ? picks : NONE;
  byCard.set(cardId, found);
  return found;
}

/** The picks connected services made on one card, oldest first. */
export function useCardPicks(cardId: string): readonly CardPick[] {
  return useSyncExternalStore(
    subscribe,
    () => picksOn(cardId),
    () => NONE,
  );
}
