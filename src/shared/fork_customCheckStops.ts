import type { CustomApiFailureCategory, CustomApiView } from "./customApi";

/** What one model's failed check found, as the connection's view says it. */
type FailedCheck = Partial<
  Pick<
    CustomApiView["models"][number],
    "ollama" | "settingsRefused" | "reasoningProfile" | "cacheRefused"
  >
>;

/**
 * Fork: whether one model's failed check ends the connection's other checks
 * (docs/custom-api.md, "Checking several models at once"). A failure of the
 * model's own leaves the others checking; one of the address, the key or the
 * server would meet every model the same way. Save in Settings and the account
 * jobs (`fork_accountSetup.ts`) both ask here, so a command stops where Save
 * does. `placeCustomApiFailure` marks the model's line for the same failures
 * this leaves running, which `fork_customCheckStops.test.ts` holds.
 */
export function customCheckStops(
  category: CustomApiFailureCategory,
  { listed, after }: { listed?: boolean | undefined; after?: FailedCheck | undefined },
): boolean {
  // An old Ollama is the server's own fault; its other refusals are one model's.
  if (after?.ollama) return after.ollama === "old";
  switch (category) {
    case "timeout":
    case "stalled":
    case "malformed":
    case "oversized":
    case "incompatible":
    case "limits":
    case "context-limit":
      return false;
    // A 404 is the model's once the server's list answered, and the address's before that.
    case "not-found":
      return !listed;
    // The server answered without this line's own reasoning or cache fields, so they are at fault.
    case "server":
      return !((after?.settingsRefused && after.reasoningProfile) || after?.cacheRefused);
    case "address":
    case "destination":
    case "network":
    case "certificate":
    case "redirect":
    case "key-rejected":
    case "access-refused":
    case "credential":
    case "header":
    case "certificate-policy":
    case "rate-limit":
    case "cancelled":
    case "closed":
      return true;
  }
}
