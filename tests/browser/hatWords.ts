/** Each drawn hat's word and the element under the letter it sits over. */
function drawnHats(): { word: string; under: Element | null }[] {
  return [...document.querySelectorAll<HTMLElement>("[data-hats-overlay] [data-hat]")].map(
    (hat) => {
      const at = hat.getBoundingClientRect();
      return {
        word: hat.dataset.hatWord ?? "",
        under: document.elementFromPoint(at.left + at.width / 2, at.bottom + 4),
      };
    },
  );
}

/** The words of hats drawn over `region`. */
export function hatWordsOver(region: Element | null): string[] {
  if (!region) return [];
  return drawnHats()
    .filter((hat) => hat.under !== null && region.contains(hat.under))
    .map((hat) => hat.word);
}
