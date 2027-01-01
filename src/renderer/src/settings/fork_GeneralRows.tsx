import { ForkAboutBuildVersionRow } from "./fork_AboutBuildVersionRow";
import { ScreenStepsRow } from "./fork_ScreenStepsRow";
import { ForkUpdateKeepsCrewRow } from "./fork_UpdateKeepsCrewRow";

/** The fork's switches in General that sit together, in the order `forkGeneralPlaces` names them. */
export function ForkGeneralRows() {
  return (
    <>
      <ScreenStepsRow />
      <ForkUpdateKeepsCrewRow />
      <ForkAboutBuildVersionRow />
    </>
  );
}
