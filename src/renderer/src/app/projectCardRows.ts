import { currentLanguage, inLanguage } from "@shared/i18n/current";
import { SOURCE_LANGUAGE } from "@shared/i18n/languages";
import * as m from "@shared/i18n/messages.generated";
import { searchWords } from "@shared/keyboardCommands";
import type { ProjectPills } from "@shared/projectFocus";
import { holdsInOrder } from "./projectSearchRows";

/** Command search's row that opens one project's card (docs/project-cards.md). */
export type ProjectCardRow = {
  projectId: string;
  label: string;
  context: string;
  refusal: null;
  card: true;
};

/**
 * Open <project> for each project the board lists, while the Projects panel
 * is there, found as Focus on <project> rows are (`projectSearchRows`): a
 * typed word matches when the row's words hold it, or when the project's
 * name holds its letters in order. Rows whose words hold every typed word
 * come first, then the ones a name's letters in order found, each in the
 * board's order, so Enter takes the closer match. Unlike Focus on, the row
 * is offered for a single project too, since a card is worth opening
 * where a focus is not.
 */
export function projectCardRows(
  pills: Pick<ProjectPills, "projects"> | null,
  here: boolean,
  query: string,
): ProjectCardRow[] {
  if (!pills || !here) return [];
  const typed = query.toLowerCase().split(/\s+/).filter(Boolean);
  const alsoEnglish = currentLanguage() !== SOURCE_LANGUAGE;
  const close: ProjectCardRow[] = [];
  const loose: ProjectCardRow[] = [];
  for (const pill of pills.projects) {
    const label = m.commandProjectCardOpen({ name: pill.name });
    const words = [
      label,
      pill.key,
      ...searchWords(m.commandProjectCardOpenWords()),
      ...(alsoEnglish
        ? inLanguage(SOURCE_LANGUAGE, () => [
            m.commandProjectCardOpen({ name: pill.name }),
            ...searchWords(m.commandProjectCardOpenWords()),
          ])
        : []),
    ]
      .join(" ")
      .toLowerCase();
    const holds = (word: string) => words.includes(word);
    const found = typed.every(holds)
      ? close
      : typed.every((word) => holds(word) || holdsInOrder(pill.name, word))
        ? loose
        : undefined;
    found?.push({ projectId: pill.id, label, context: pill.key, refusal: null, card: true });
  }
  return [...close, ...loose];
}
