import { updatedModelChoice } from "../acp/acpReading";

// The prompt's blocks and a session update's model choice are the shared ACP
// client's (`src/core/acp`), as OpenCode's sessions read them too.
export { acpPromptBlocks as promptBlocks } from "../acp/acpPrompt";
export { updatedModelChoice } from "../acp/acpReading";

export function currentModelOf(update: Record<string, unknown>): string | undefined {
  return updatedModelChoice(update)?.current;
}
