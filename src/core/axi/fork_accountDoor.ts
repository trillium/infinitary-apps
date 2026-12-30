import { setupOpSchema } from "@shared/fork_accountSetup";
import { zodRefusal } from "@shared/zodRefusal";
import type { AccountSetup, SetupRequest } from "../accounts/fork_accountSetup";
import { asTheCommand } from "../askedFromTheCommand";

/**
 * Fork: one ask of the account jobs at the command's door
 * (docs/helper/fork_account-commands.md, "A job that runs on"). Each request
 * a job sends is one of the published contract's, asked as the command's, so
 * what it changes is recorded as the captain's from the command. The door's
 * caller is the captain's own shell, which may approve plain http to anywhere.
 */
export async function accountsAsked(
  accounts: Pick<AccountSetup, "handle"> | undefined,
  input: unknown,
  request: SetupRequest,
  invalid: (words: string) => Error,
): Promise<Record<string, unknown>> {
  // i18n-exempt: a terminal command's answer, never shown in the window
  if (!accounts) throw new Error("This Infinitary sets up no accounts from the command.");
  const parsed = setupOpSchema.safeParse(input);
  if (!parsed.success) throw invalid(zodRefusal(parsed.error.issues, { prefix: "account" }));
  return asTheCommand(() => accounts.handle(parsed.data, request, { publicHttp: true }));
}
