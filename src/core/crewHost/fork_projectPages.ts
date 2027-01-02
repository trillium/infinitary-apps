import { askingView } from "../askedFromAView";
import { captainShowsDialogs, type HomeBrowsers } from "../placed/placedBrowsers";
import { OPEN_PAGE, type OpenedPage, type OpenPageAsk } from "./fork_hostBrowsers";
import { heldBeside, hostedCrew } from "./fork_hostedCrew";
import { messageOf } from "./fork_hostWire";

/** A page from the project of a task held here opens where its browser is, which its host runs. */
export function openPagesBeside(home: HomeBrowsers): void {
  const openPage = home.openPage.bind(home);
  home.openPage = async (task, page) => {
    const browsers = heldBeside(task) ? hostedCrew()?.browsers : undefined;
    if (!browsers) return openPage(task, page);
    const captain = { here: askingView() === undefined, dialogs: captainShowsDialogs() };
    const asked: OpenPageAsk = { task, page, ...captain };
    return browsers
      .ask(OPEN_PAGE, [asked])
      .then((opened) => opened as OpenedPage)
      .catch((error: unknown): OpenedPage => ({ ok: false, text: messageOf(error) }));
  };
}
