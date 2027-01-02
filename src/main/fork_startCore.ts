import { startCore as startHome } from "@core/index";
import { hostPlatform } from "@core/platform";
import { settingFrom } from "@shared/envSettings";
import { app } from "electron";

/**
 * Starts this computer's own core, with its Claude crew in crew hosts where a
 * development run asks for them with `INFINITARY_CREW_HOST=1`
 * (docs/helper/fork_crew-host.md). An installed app never reads the setting,
 * so no build a person runs starts a host.
 */
export const startCore: typeof startHome = async (host, options) => {
  const start = () => startHome(host, options);
  if (app.isPackaged || hostPlatform() !== "darwin") return start();
  if (settingFrom(process.env, "CREW_HOST") !== "1") return start();
  const { withCrewHosts } = await import("./fork_crewHosts");
  return withCrewHosts(host.app.userDataDir, start);
};
