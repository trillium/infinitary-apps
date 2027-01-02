/**
 * A count in the form the frame document's locale gives numbers
 * (`data-locale`, docs/i18n.md "Formats"), which the task board's paging
 * takes too; the runtime's own where the document names none.
 */
export function countWords(value: number): string {
  return value.toLocaleString(
    globalThis.document?.documentElement.getAttribute("data-locale") ?? undefined,
  );
}
