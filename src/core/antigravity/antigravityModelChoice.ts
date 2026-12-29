import * as m from "@shared/i18n/messages.generated";
import type { ModelChoice, OfferedModel } from "../acp/acpReading";

/**
 * Orchestrator models pair a planner and an executor that Antigravity's own
 * settings choose, with a thinking level of its own, none of which
 * Infinitary can choose or show (INF-9508, kept on the #982 plan).
 */
export function isOrchestratorModel(model: OfferedModel): boolean {
  return /orchestrator/i.test(model.id) || /orchestrator/i.test(model.name);
}

/**
 * Infinitary runs every model the program offers a sign-in, Claude's on a
 * paid Google AI plan included, since agy 1.5.1 offers every model on the
 * account to every ACP client (#982). It leaves out Antigravity's
 * Orchestrator pairings (INF-9508).
 */
export function isOfferedAntigravityModel(model: OfferedModel): boolean {
  return !isOrchestratorModel(model);
}

/** The refusal words when a session is asked for, or moved to, a model it does not run. */
export function antigravityModelRefusal(model: OfferedModel): string {
  return m.accountsAntigravityOrchestrator({ model: model.name });
}

/**
 * The model a session runs on: the one asked for, which must be offered
 * and never an Orchestrator, else the program's current one when it passes,
 * else the first offered one that passes. A string is the refusal's words.
 */
export function chooseAntigravityModel(
  choice: ModelChoice,
  wanted: string | undefined,
): OfferedModel | string {
  // A program that lists nothing offers only its own model.
  const own = choice.offered.length === 0;
  const offered = own
    ? choice.current
      ? [{ id: choice.current, name: choice.current }]
      : []
    : choice.offered;
  if (offered.length === 0) return m.accountsAntigravityNoModel();
  const runs = offered.filter(isOfferedAntigravityModel);
  if (wanted !== undefined) {
    const found = runs.find((model) => model.id === wanted);
    if (found) return found;
    const named = offered.find((model) => model.id === wanted);
    if (named) return antigravityModelRefusal(named);
    if (isOrchestratorModel({ id: wanted, name: wanted })) {
      return m.accountsAntigravityOrchestrator({ model: wanted });
    }
    return m.accountsAntigravityModelNotOffered({ model: wanted });
  }
  const current = runs.find((model) => model.id === choice.current);
  if (current) return current;
  if (runs[0]) return runs[0];
  return own && offered[0]
    ? antigravityModelRefusal(offered[0])
    : m.accountsAntigravityOnlyOrchestrator();
}
