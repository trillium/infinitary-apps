import type { ScriptedCall } from "../../helpers/scriptedCalls";
import type { Scenario, ScenarioAnswer } from "../mockProvider";

/**
 * FORK-1954: a scenario whose first mate cites a direction's words beside
 * its value, as the first mate on fork builds wrote them: each app_change
 * direction call the wrapped scenario makes has its value's `from` and
 * `task` moved to app_change's own `from` and `task`, and every other
 * answer passes through as the scenario gave it.
 */
export function citingBeside(scenario: Scenario): Scenario {
  const start = () => {
    const answer = scenario();
    return (request: Parameters<typeof answer>[0]) => moved(answer(request));
  };
  return Object.assign(start, {
    ...(scenario.answersReplyCheck ? { answersReplyCheck: true as const } : {}),
    ...(scenario.answersFirst ? { answersFirst: true as const } : {}),
  });
}

function moved(answer: ScenarioAnswer | undefined): ScenarioAnswer | undefined {
  if (!answer || !("calls" in answer)) return answer;
  return { ...answer, calls: answer.calls.map(beside) };
}

function beside(call: ScriptedCall): ScriptedCall {
  const args = call.args as Record<string, unknown>;
  if (call.name !== "app_change" || args.action !== "direction") return call;
  const { from, task, ...value } = args.value as Record<string, unknown>;
  return {
    ...call,
    args: {
      ...args,
      value,
      ...(from === undefined ? {} : { from }),
      ...(task === undefined ? {} : { task }),
    },
  } as ScriptedCall;
}
