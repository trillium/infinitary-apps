export type CapCondition = { k: "agents"; max: number } | { k: "other" };

export type CapVerdict = { ok: true } | { ok: false; index: number; max: number };

// Proved: when this reports no failure, `agents` is below the `max` of every
// "agents" condition; when it names a failure, that condition is full
// (`agents >= max`) and is the first full one. Re-check with
// `lsc check --backend=dafny src/shared/agentCap.ts` (LemmaScript 0.6.25, Dafny 4.11).
//@ ensures \result.ok == true ==> forall(i, 0 <= i && i < conditions.length ==> conditions[i].k != "agents" || agents < conditions[i].max)
//@ ensures \result.ok == false ==> 0 <= \result.index && \result.index < conditions.length && conditions[\result.index].k == "agents" && agents >= conditions[\result.index].max && \result.max == conditions[\result.index].max && forall(j, 0 <= j && j < \result.index ==> conditions[j].k != "agents" || agents < conditions[j].max)
export function firstFullCap(conditions: CapCondition[], agents: number): CapVerdict {
  for (let i = 0; i < conditions.length; i++) {
    //@ invariant 0 <= i && i <= conditions.length
    //@ invariant forall(j, 0 <= j && j < i ==> conditions[j].k != "agents" || agents < conditions[j].max)
    const condition = conditions[i];
    if (condition.k === "agents" && agents >= condition.max) {
      return { ok: false, index: i, max: condition.max };
    }
  }
  return { ok: true };
}
