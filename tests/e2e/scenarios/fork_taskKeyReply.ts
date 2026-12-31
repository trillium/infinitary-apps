import { emoteMark } from "../../../src/core/orchestrator/emoteMarks";
import type { Scenario, ScenarioAnswer } from "../mockProvider";

/** The first mate says it started `startedTask`, whose key the spec sets from the task it seeded. */
export const STARTED_ASK = "can you please drive everything yourself";
/** A key-shaped word: no project has this short code. */
const NO_TASK = "F13-572";
/** What the reply ends with, once it is drawn whole. */
export const NO_TASK_WORDS = `${NO_TASK} is a part number`;

export const startedTask = { key: "" };

export const startedReply: Scenario =
  () =>
  ({ isFirstmate, wantsStream, latestUserTail }): ScenarioAnswer | undefined => {
    if (!isFirstmate || !wantsStream || !latestUserTail.includes(STARTED_ASK)) return undefined;
    // Words alone are not taken as the answer to a message that asks for something; the emote mark closes it.
    return {
      text: `I started ${startedTask.key}, "Re-scope agentic to Infinitary". ${NO_TASK_WORDS}.\n${emoteMark("salute")}`,
    };
  };
