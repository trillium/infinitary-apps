import { keepConversationsWhen } from "../claude/fork_keptSwitch";
import { drawMermaidWhen } from "../prompts/fork_mermaidGuide";
import { cardMermaid } from "../storage/fork_cardMermaid";
import { updateKeepsCrew } from "../storage/fork_updateKeepsCrew";
import type { SettingsStore } from "../storage/settingsStore";

/**
 * The fork's crew switches the home reads from Settings, as the supervisor's
 * options are built: the option each one is, and, for a switch a session reads
 * with no option to carry it, its reader. Binding here puts the reader in
 * place before the supervisor can open any crewmate, and each read is live,
 * so a change in Settings needs no restart.
 */
export function forkCrewSettings(settings: Pick<SettingsStore, "getAppearance" | "prefixed">): {
  crewFinishesDeclared: () => boolean;
} {
  keepConversationsWhen(() => updateKeepsCrew(settings));
  drawMermaidWhen(() => cardMermaid(settings));
  return {
    crewFinishesDeclared: () => settings.getAppearance().crewFinishesDeclared !== false,
  };
}
