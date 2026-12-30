import { ForkAccountSetupRow } from "./fork_AccountSetupRow";
import { InboxCrewRow } from "./InboxCrewRow";

/**
 * Fork: the switches in the Infinitary command's box while the command is
 * on, drawn from one line of the box so a new one adds none there: Let the
 * crew run it, and Set up accounts.
 */
export function ForkInboxRows({ changed }: { changed: unknown }) {
  return (
    <>
      <InboxCrewRow changed={changed} />
      <ForkAccountSetupRow changed={changed} />
    </>
  );
}
