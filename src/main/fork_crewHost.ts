import { basename, dirname, isAbsolute, join } from "node:path";
import { CrewHost } from "@core/crewHost/fork_crewHost";
import { openCrewWork } from "@core/crewHost/fork_crewWork";
import { hostPlaces, hostsDir } from "@core/crewHost/fork_hostFolder";
import { withScripted } from "@core/crewHost/fork_scriptedSession";
import { folderHolder } from "@core/helper/lock";
import { captureLoginPath } from "@core/hostEnv";
import { hostPlatform } from "@core/platform";
import { app } from "electron";
import { ownHostBuild } from "./fork_hostBuild";
import { createAxiProcessSpawner } from "./host/axiProcess";
import { shareKeptProfile } from "./host/fork_keptProfile";
import { hostProbes } from "./host/hostProbes";
import { createLocalDialProcessSpawner } from "./host/localDialProcess";
import { createTaskBrowserHost } from "./host/taskBrowser";
import { errorText } from "./processErrors";
import { onStopSignals } from "./stopSignals";

/**
 * The app started as `<app> work crew-host <folder>`
 * (docs/helper/fork_crew-host.md): the process that holds conversations beside
 * the app, under a launchd job of its own (`fork_hostJob.ts`). It has no
 * window, no Dock icon and no core, and ends by itself once it holds nothing.
 *
 * What it holds them with is `openCrewWork`; what only an Electron process
 * has, its hidden windows and its child processes, is made here.
 */
export function runCrewHost(dir: string | undefined, mainDir: string): void {
  const dataDir = dir && dirname(dirname(dir));
  // Only a folder the app made for a host: the words are any program's to type.
  if (!dir || !dataDir || !isAbsolute(dir) || dirname(dir) !== hostsDir(dataDir)) {
    // i18n-exempt: an error of a start no person types, read by developers
    process.stderr.write("A crew host starts from the folder the app made for it.\n");
    process.exit(1);
  }
  const id = basename(dir);
  if (hostPlatform() === "darwin") app.setActivationPolicy("prohibited");
  // One process, as the work mode is (./work.ts): nothing is ever drawn.
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("in-process-gpu");
  app.commandLine.appendSwitch("enable-features", "NetworkServiceInProcess2");
  app.setPath("userData", hostPlaces(dir).chromium);
  shareKeptProfile(dataDir, false);
  app.on("window-all-closed", () => {});

  // Its job's log: each line dated, since it covers every run of the host.
  const log = (line: string) => console.info(`${new Date().toISOString()} ${line}`);
  let stopping = false;
  let host: CrewHost | undefined;
  const stop = () => {
    stopping = true;
    void host?.stop();
  };
  onStopSignals(stop);
  let ended = false;
  // Electron takes the first stop signal as a quit: the host lets go first.
  app.on("will-quit", (event) => {
    if (ended) return;
    event.preventDefault();
    stop();
  });
  const hold = async () => {
    host = await CrewHost.start({
      dataDir,
      crewmatesDir: join(dataDir, "crewmates"),
      dir,
      id,
      build: await ownHostBuild(),
      work: async (place) => {
        // The person's search path, for the crew's shells and the Claude client.
        await captureLoginPath();
        const resources = app.isPackaged
          ? process.resourcesPath
          : join(app.getAppPath(), "resources");
        const { mediaProbe, typefaceProbe } = hostProbes();
        const work = await openCrewWork(place, {
          dataDir,
          version: app.getVersion(),
          packaged: app.isPackaged,
          binDir: join(resources, "axi-bin"),
          gitHelper: join(resources, "git-credential-infinitary"),
          browser: {
            host: createTaskBrowserHost(),
            spawner: createAxiProcessSpawner(join(mainDir, "axiProcess.js")),
            localDialProcess: createLocalDialProcessSpawner(join(mainDir, "localDialProcess.js")),
          },
          probes: {
            ...(mediaProbe ? { mediaProbe } : {}),
            ...(typefaceProbe ? { typefaceProbe } : {}),
          },
        });
        return app.isPackaged ? work : withScripted(work);
      },
      log,
    });
    if (stopping) void host.stop();
    // i18n-exempt: a line of the log, which developers read
    log(`crew host ${id} is open`);
    await host.ended;
    // i18n-exempt: a line of the log, which developers read
    log(`crew host ${id} let go of everything`);
  };
  // Not waited for: Electron is ready only once the entry that called this has ended (./index.ts).
  void hold().then(
    () => {
      ended = true;
      app.exit(0);
    },
    (error: unknown) => {
      // Its job starts it again, but for a folder another process works from, which a second
      // start would only find so again.
      // i18n-exempt: a line of the log, which developers read
      log(`could not start: ${errorText(error)}`);
      app.exit(folderHolder(dir) === null ? 1 : 0);
    },
  );
}
