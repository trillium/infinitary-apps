import * as m from "@shared/i18n/messages.generated";
import type { ProjectPills } from "@shared/projectFocus";
import { matchedPills } from "./projectSearchRows";

/** Command search's row that opens one project's card (docs/fork_project-cards.md). */
export type ProjectCardRow = {
  projectId: string;
  label: string;
  context: string;
  refusal: null;
  card: true;
};

/**
 * Open <project> for each project the board lists, while the Projects panel
 * is there, found as Focus on <project> rows are (`matchedPills`). Unlike
 * Focus on, the row is offered for a single project too, since a card is
 * worth opening where a focus is not.
 */
export function projectCardRows(
  pills: Pick<ProjectPills, "projects"> | null,
  here: boolean,
  query: string,
): ProjectCardRow[] {
  if (!pills || !here) return [];
  return matchedPills(
    pills.projects,
    query,
    (name) => m.commandProjectCardOpen({ name }),
    m.commandProjectCardOpenWords,
  ).map((pill) => ({
    projectId: pill.id,
    label: m.commandProjectCardOpen({ name: pill.name }),
    context: pill.key,
    refusal: null,
    card: true,
  }));
}
