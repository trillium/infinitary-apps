import { currentLanguage, inLanguage } from "@shared/i18n/current";
import { SOURCE_LANGUAGE } from "@shared/i18n/languages";
import * as m from "@shared/i18n/messages.generated";
import { searchWords } from "@shared/keyboardCommands";
import type { ProjectPill } from "@shared/projectFocus";
import type { ProjectFocusState } from "./projectFocus";

/** Command search's row for one project the top bar's pill offers (docs/project-focus.md). */
export type ProjectSearchRow = {
  projectId: string;
  label: string;
  context: string;
  refusal: string | null;
};

/**
 * Whether `name` holds every letter of `word` in that order, in any case,
 * with anything between them: "qlab" is in "quota-lab", as VS Code's
 * command palette matches. It is kept to a project's name, since a few
 * letters in order would match most of the window's long command labels.
 */
export function holdsInOrder(name: string, word: string): boolean {
  const text = name.toLowerCase();
  let at = 0;
  for (const letter of word.toLowerCase()) {
    at = text.indexOf(letter, at);
    if (at < 0) return false;
    at += letter.length;
  }
  return true;
}

/**
 * The pills a typed query finds, as a command search row for a project does:
 * a typed word matches when the row's words (its label, the project's key
 * and the command's own words, in the window's language and in English)
 * hold it, or when the project's name holds its letters in order
 * (`holdsInOrder`). Rows whose words hold every typed word come first, then
 * the ones only a name's letters in order found, each in the pill's order,
 * so Enter takes the closer match. Focus on and Open rows share it.
 */
export function matchedPills(
  pills: readonly ProjectPill[],
  query: string,
  label: (name: string) => string,
  commandWords: () => string,
): ProjectPill[] {
  const typed = query.toLowerCase().split(/\s+/).filter(Boolean);
  const alsoEnglish = currentLanguage() !== SOURCE_LANGUAGE;
  const close: ProjectPill[] = [];
  const loose: ProjectPill[] = [];
  for (const pill of pills) {
    const words = [
      label(pill.name),
      pill.key,
      ...searchWords(commandWords()),
      ...(alsoEnglish
        ? inLanguage(SOURCE_LANGUAGE, () => [label(pill.name), ...searchWords(commandWords())])
        : []),
    ]
      .join(" ")
      .toLowerCase();
    const holds = (word: string) => words.includes(word);
    if (typed.every(holds)) close.push(pill);
    else if (typed.every((word) => holds(word) || holdsInOrder(pill.name, word))) loose.push(pill);
  }
  return [...close, ...loose];
}

/**
 * Focus on each project the pill offers, while the pill shows, found by
 * "filter by project" and the project's name or key (`matchedPills`). The
 * focused project says it is focused now.
 */
export function projectSearchRows(
  focus: Pick<ProjectFocusState, "pills" | "shown" | "focus">,
  query: string,
): ProjectSearchRow[] {
  if (!focus.pills || !focus.shown) return [];
  return matchedPills(
    focus.pills.projects,
    query,
    (name) => m.commandProjectFocusOn({ name }),
    m.commandProjectFocusOnWords,
  ).map((pill) => ({
    projectId: pill.id,
    label: m.commandProjectFocusOn({ name: pill.name }),
    context: pill.key,
    refusal: pill.id === focus.focus ? m.refuseProjectFocusedNow() : null,
  }));
}
