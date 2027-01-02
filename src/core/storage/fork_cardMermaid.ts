import type { SettingsStore } from "./settingsStore";

/** The settings table's row for the switch "Mermaid graphs in cards" (Settings, General). */
export const CARD_MERMAID = "card-mermaid";

type Rows = Pick<SettingsStore, "prefixed">;

/** Whether a card draws the graphs written in it as Mermaid text (docs/fork_card-mermaid.md): on unless it was turned off. */
export function cardMermaid(settings: Rows): boolean {
  return settings.prefixed(CARD_MERMAID).get("") !== false;
}

export function setCardMermaid(settings: Rows, enabled: boolean): void {
  settings.prefixed(CARD_MERMAID).set("", enabled);
}
