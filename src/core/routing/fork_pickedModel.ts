import { AsyncLocalStorage } from "node:async_hooks";

type ModelRef = { provider: string; id: string };

/**
 * The model an account pick is for, where the pick itself names none (fork;
 * docs/fork_account-models.md). A decision question, a program's question, a
 * web search and a move home each choose a model first and then ask for an
 * account of its provider, by the same pick a crewmate's start asks with its
 * model. The account model rules are hard limits, so those picks are read
 * for the model their call will run on, carried here through the pick's own
 * waits to the one place that reads the rules (`RuledAccountSelector`).
 */
const picked = new AsyncLocalStorage<ModelRef>();

// An id no saved model names: an account with a list never runs it, and no model kept to accounts is it.
// i18n-exempt: a model id that is never shown, read only by the rules
const UNNAMED = "(a model the caller did not name)";

/** Runs an account pick for the model its call will run on; with no model, as the pick stands. */
export function pickingFor<T>(model: ModelRef | undefined, pick: () => T): T {
  return model ? picked.run(model, pick) : pick();
}

/**
 * A helper call's pick (`selectAccount`, as `QuestionTurnsOptions` and the
 * home's web search name it), read for the model the call will run on.
 */
export function accountForModel<A>(
  options: { selectAccount(taskId: string, provider: string): A },
  taskId: string,
  model: ModelRef,
): A {
  return pickingFor(model, () => options.selectAccount(taskId, model.provider));
}

/**
 * A search row's bind for the model it searches with. A row with no model
 * leaves the choice to its client, so it is read as a model no rule names:
 * an account kept to a list of models takes no such search.
 */
export function bindingForSearch<T>(
  provider: string,
  model: ModelRef | undefined,
  bind: () => T,
): T {
  return picked.run(model ?? unnamedModel(provider), bind);
}

/** The model the pick running now is for, where its caller said one. */
export function modelBeingPicked(): ModelRef | undefined {
  return picked.getStore();
}

/** The model a pick of `provider` that names none is for: its caller's, else one no rule names. */
export function pickedModel(provider: string): ModelRef {
  const model = picked.getStore();
  return model?.provider === provider ? model : unnamedModel(provider);
}

export function unnamedModel(provider: string): ModelRef {
  return { provider, id: UNNAMED };
}
