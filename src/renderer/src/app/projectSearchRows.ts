import { currentLanguage, inLanguage } from "@shared/i18n/current";
import { SOURCE_LANGUAGE } from "@shared/i18n/languages";
import * as m from "@shared/i18n/messages.generated";
import { searchWords } from "@shared/keyboardCommands";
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
 * Focus on each project the pill offers, while the pill shows, found by
 * "filter by project" and the project's name or key: a typed word matches
 * when the row's words hold it, as every command's do, or when the
 * project's name holds its letters in order (`holdsInOrder`). Rows whose
 * words hold every typed word come first, then the ones only a name's
 * letters in order found, each in the pill's order, so Enter takes the
 * closer match. The focused project says it is focused now.
 */
export function projectSearchRows(
  focus: Pick<ProjectFocusState, "pills" | "shown" | "focus">,
  query: string,
): ProjectSearchRow[] {
  if (!focus.pills || !focus.shown) return [];
  const typed = query.toLowerCase().split(/\s+/).filter(Boolean);
  const alsoEnglish = currentLanguage() !== SOURCE_LANGUAGE;
  const close: ProjectSearchRow[] = [];
  const loose: ProjectSearchRow[] = [];
  for (const pill of focus.pills.projects) {
    const label = m.commandProjectFocusOn({ name: pill.name });
    const words = [
      label,
      pill.key,
      ...searchWords(m.commandProjectFocusOnWords()),
      ...(alsoEnglish
        ? inLanguage(SOURCE_LANGUAGE, () => [
            m.commandProjectFocusOn({ name: pill.name }),
            ...searchWords(m.commandProjectFocusOnWords()),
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
    found?.push({
      projectId: pill.id,
      label,
      context: pill.key,
      refusal: pill.id === focus.focus ? m.refuseProjectFocusedNow() : null,
    });
  }
  return [...close, ...loose];
}
