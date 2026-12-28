import type { UsageNow } from "@shared/usageNow";
import type { CaptainConnection } from "./captainCommands";
import type { AxiArguments } from "./cli";
import type { CaptainHelpers } from "./windowProgramCommands";

/** `usage`'s usage line (docs/usage-now.md). */
// i18n-exempt: a terminal command's usage, never shown in the window
export const USAGE_USAGE = "usage [--json]";

/**
 * The fork's `usage` command: `inf:usage:now` as the core answers it, in the
 * terminal's usual encoding, or with `--json` as the read is, so a script and
 * the MCP tool agree.
 */
export function usageCommand({
  invalid,
  read,
  printed,
}: Pick<CaptainHelpers, "invalid" | "read" | "printed">) {
  return async (args: AxiArguments, connection: CaptainConnection): Promise<string> => {
    // i18n-exempt: the command answers in English, as its usage line does
    if (args.positional.length > 0) invalid("usage takes no words", [`Usage: ${USAGE_USAGE}`]);
    const now = await read<UsageNow>(connection, "usage", "inf:usage:now");
    return printed(args, now as unknown as Record<string, unknown>, []);
  };
}
