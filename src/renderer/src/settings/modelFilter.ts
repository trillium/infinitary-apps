import type { SlotModelView } from "@shared/modelSlots";

/**
 * What the Models board's filter row holds (design skill: ModelsBoard, "The
 * filter row"): the words typed, the providers picked, and whether only
 * new models show. It narrows what the board draws and nothing else: it is
 * never saved, and it never changes what is listed or routed.
 */
export type ModelFilter = {
  query: string;
  /** Provider ids; none picked means every provider. */
  providers: readonly string[];
  newOnly: boolean;
};

export const NO_FILTER: ModelFilter = { query: "", providers: [], newOnly: false };

/**
 * "Filter models" in command search: the Intelligence tab reads this item
 * and unfolds the board, and focus lands in the filter row's field.
 */
export const MODELS_FILTER_ITEM = "models-filter";
export const MODELS_FILTER_FIELD = "[data-models-filter-field]";

type Filtered = Pick<SlotModelView, "provider" | "providerLabel" | "label" | "id" | "isNew">;

/**
 * Whether a model matches what was typed: every word, anywhere in the
 * provider, the label or the id - "opus 4.8" finds "Claude Opus 4.8". The
 * board's filter and each level's Add model search both read it.
 */
export function matchesQuery(model: Filtered, query: string): boolean {
  const haystack = `${model.providerLabel} ${model.label} ${model.id}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((term) => haystack.includes(term));
}

/** Whether a model stays on the board under the filter. */
export function matchesFilter(model: Filtered, filter: ModelFilter): boolean {
  return (
    matchesQuery(model, filter.query) &&
    (filter.providers.length === 0 || filter.providers.includes(model.provider)) &&
    (!filter.newOnly || model.isNew === true)
  );
}

/** Whether the filter hides anything at all: words, a provider or New. */
export function filterIsOn(filter: ModelFilter): boolean {
  return filter.query.trim() !== "" || filter.providers.length > 0 || filter.newOnly;
}

/** Each provider on the board once, in the board's order (provider A-Z), for its pills. */
export function boardProviders(
  models: readonly Pick<SlotModelView, "provider" | "providerLabel">[],
): { provider: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const model of models) {
    if (!seen.has(model.provider)) seen.set(model.provider, model.providerLabel);
  }
  return [...seen].map(([provider, label]) => ({ provider, label }));
}
