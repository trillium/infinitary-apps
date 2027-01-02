import { ScreenStepsRow } from "./fork_ScreenStepsRow";
import { ForkSlowCallsRow } from "./fork_SlowCallsRow";
import { ForkUpdateKeepsCrewRow } from "./fork_UpdateKeepsCrewRow";

/** The fork's switches in General that sit together, in the order `forkGeneralPlaces` names them. */
export function ForkGeneralRows() {
  return (
    <>
      <ScreenStepsRow />
      <ForkUpdateKeepsCrewRow />
      <ForkSlowCallsRow />
    </>
  );
}
