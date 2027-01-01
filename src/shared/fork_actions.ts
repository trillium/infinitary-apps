import { forkIntelligenceLines } from "./fork_intelligenceActions";
import { screenActionLines } from "./fork_screenActions";
import { forkSwitchLines } from "./fork_switchActions";

/** The fork's own action lines, in one spread of `actionLines` so a new one adds no line to upstream's file. */
export const forkActionLines = {
  ...forkIntelligenceLines,
  ...forkSwitchLines,
  ...screenActionLines,
};
