import * as m from "@shared/i18n/messages.generated";
import type { MintProblem } from "./claudeTokenFolder";

/**
 * What a guided add that stopped says, in the person's words: Settings draws it
 * under the home's own add, and a computer that runs work sends it as the end
 * of a token's sign-in (`setup-token-mint-on-work`).
 */
export const MINT_PROBLEM_WORDS: Record<MintProblem, () => string> = {
  name: m.settingsClaudeTokensProblemName,
  exists: m.settingsClaudeTokensProblemExists,
  busy: m.settingsClaudeTokensProblemBusy,
  "no-client": m.settingsClaudeTokensProblemNoClient,
  unsupported: m.settingsClaudeTokensProblemUnsupported,
  timeout: m.settingsClaudeTokensProblemTimeout,
  client: m.settingsClaudeTokensProblemClient,
  ended: m.settingsClaudeTokensProblemEnded,
  write: m.settingsClaudeTokensProblemWrite,
  cancelled: m.settingsClaudeTokensProblemCancelled,
  other: m.settingsClaudeTokensProblemOther,
};
