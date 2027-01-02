import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { FEEDBACK_COMMAND } from "@shared/feedback";
import type { WorkInvokeChannel } from "@shared/ipc";
import { SHARE_COMMAND } from "@shared/listingShare";
import { LOAD_COMMAND } from "@shared/load";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { isBrowserOrderChannel } from "@shared/workBrowsers";
import type { CountedTime } from "../axi/fork_countedTime";
import type { ChannelRelay } from "../axi/fork_hostedChannel";
import { AXI_ANSWER_TIME_ENV } from "../axi/names";
import { ownPlaceCommands } from "../axi/ownPlace";
import type { OpAnswer } from "../axi/protocol";
import type { FilePicker } from "../browser/captainFiles";
import { resolvePlacedClaudePolicyFixture } from "../claude/claudeAccess";
import { claudeReportingDeps } from "../claude/claudeCostPolicy";
import { claudePersonSetupDeps } from "../claude/claudePersonEnv";
import { defaultClaudeConfigDir } from "../claude/claudeQuota";
import { readSetupToken, setupTokenRoute } from "../claude/claudeSetupToken";
import { installedTokenFolder } from "../claude/claudeTokenFolder";
import { keepConversationsWhen } from "../claude/fork_keptSwitch";
import { SharedStores, sharedStoresDir, shareStores } from "../claude/fork_sharedStores";
import { createClaudeSessionFactory } from "../claude/session";
import {
  accountSessionToken,
  readAccountSetupToken,
  readSetupTokenMarker,
  tokenCommandSet,
} from "../claude/setupTokens";
import { protectedPlaces } from "../files/fileReach";
import { ForgeSignInStore, forgeSignInProviders, forgeSignInServers } from "../forge";
import { forgeGitHosts } from "../forge/forgeHostsOnFile";
import type { ComputerBrowsersOptions } from "../helper/browsers";
import { claudeFoldersHere } from "../helper/claudeFolders";
import { PLACED_CLAUDE_ENV } from "../helper/conversations";
import type { SessionHost } from "../helper/sessionHost";
import type { SessionHostOptions } from "../helper/sessionHostOptions";
import { hostEnv } from "../hostEnv";
import { JOB_ID, JobManager } from "../jobs/jobManager";
import { Ticker } from "../orchestrator/ticker";
import { appPathsFor } from "../paths";
import { CREWMATE_TOOLS, HOME_ONLY_TOOLS, RUN_THERE_TOOLS } from "../pi/crewmateTaskTools";
import { CREW_GUIDE_TOOL_NAME } from "../prompts/crewGuides";
import type { SessionFactories, SessionSpec } from "../session/session";
import { boundTool, type CrewmateTool } from "../session/tools";
import { readStandIns } from "../standIns";
import { sendTaskCallsHome } from "../toolActivity/sendHome";
import { ACCOUNT_NEWS, type AskApp } from "./fork_hostAsks";
import { OPEN_PAGE, type OpenPageAsk } from "./fork_hostBrowsers";
import type { OpenedHere } from "./fork_hostedTasks";
import type { HostFolder } from "./fork_hostFolder";
import { openHostGit } from "./fork_hostGit";
import { ToldPrograms } from "./fork_hostPrograms";
import { openHostTaskBrowsers } from "./fork_hostTaskBrowsers";

/**
 * What a crew host holds the home's Claude crewmates with
 * (docs/helper/fork_crew-host.md): this computer's own Claude client on the
 * home's account folders, a shell whose long commands are background jobs here,
 * the task's browser, its command channel and a git endpoint, each kept in this
 * process so none of them ends with the app. It is a computer that runs work
 * with the home's own things: every rule of the home's record, accounts and
 * allowances is asked of the app (`fork_hostAsks.ts`).
 */

/** What only the program that starts a host can hand it: its windows and its own files. */
export type CrewWorkParts = {
  dataDir: string;
  version: string;
  packaged: boolean;
  /** The folder of the app's own commands (`resources/axi-bin`). */
  binDir: string;
  /** The shipped git credential helper. */
  gitHelper: string;
  browser: Pick<ComputerBrowsersOptions, "host" | "spawner" | "localDialProcess">;
  probes?: Pick<SessionHostOptions, "mediaProbe" | "typefaceProbe">;
};

/** The host as its work reads it. */
export type WorkPlace = {
  folder: HostFolder;
  ask(channel: WorkInvokeChannel, args: unknown, signal?: AbortSignal): Promise<unknown>;
  askApp: AskApp;
  linked(): boolean;
  /** What the app named as the task's conversation opened. */
  named(task: string): OpenedHere | undefined;
  tasks: SessionHostOptions["tasks"];
  homeChanges(): readonly string[] | null;
  counted: CountedTime;
  log(line: string): void;
};

/** What a crew host is given to hold conversations with. */
export type HostWork = {
  session: Pick<SessionHostOptions, "factories" | "bind"> & Partial<SessionHostOptions>;
  /** The `SessionHost` exists: what runs here tells it from now on. */
  attach?(host: SessionHost): void;
  /** An app was welcomed. */
  greeted?(): void;
  /** No app is there any more. */
  away?(): void;
  /** Answers what no conversation does, such as the task's browser; undefined for every other order. */
  order?(channel: string, args: unknown): Promise<unknown> | undefined;
  /** Whether programs of the task still run here beside its conversation. */
  working?(task: string): boolean;
  /** The task is another host's from now on, or nobody's. */
  letGo?(task: string): void;
  close(): Promise<void> | void;
};

/** The load line's, feedback's and sharing's commands, which the app answers on its own channel. */
const RELAYED: ReadonlySet<string> = new Set([LOAD_COMMAND, FEEDBACK_COMMAND, SHARE_COMMAND]);

/** How soon the captain's view reads what a page says of itself after it opened, such as its title. */
const RETELL_MS = 500;

export async function openCrewWork(place: WorkPlace, parts: CrewWorkParts): Promise<HostWork> {
  const { folder, ask, askApp, linked, log, tasks } = place;
  const { dataDir, packaged } = parts;
  const paths = appPathsFor(dataDir);
  const standIns = readStandIns(packaged, process.env);
  const ticker = new Ticker();
  ticker.start();
  shareStores(new SharedStores(sharedStoresDir(dataDir)));
  const programs = new ToldPrograms(folder.id, askApp, linked);
  let host: SessionHost | undefined;
  const jobs = new JobManager({
    shellGroups: programs.shellGroups,
    rows: tasks.jobRowStore,
    onChange: () => host?.jobsChanged(),
    onExit: (exit) => host?.jobExit(exit),
    now: ticker.now,
    // Beside the window that draws the character, as the app's own are.
    belowUi: true,
  });
  const forges = new ForgeSignInStore(paths.forgesDir);
  const git = await openHostGit({
    dir: folder.places.gitEndpoint,
    helper: parts.gitHelper,
    packaged,
    store: forges,
    gitHosts: () =>
      forgeGitHosts(
        {
          store: forges,
          providers: forgeSignInProviders({ packaged }),
          servers: forgeSignInServers({ packaged }),
        },
        { servers: true },
      ),
    ask: askApp,
    linked,
    log,
  });
  const relay: ChannelRelay = {
    serves: (tool) => RELAYED.has(tool),
    ask: (task, command, message) => {
      if (!RELAYED.has(command.tool)) return undefined;
      const { hold } = (message.input ?? {}) as { hold?: unknown };
      if (message.op === "load.own")
        return ownPlaceCommands(command.cwd).then((commands) => ({ data: { commands } }));
      // Its own background jobs are this process's to stop.
      if (message.op === "load.cancel" && typeof hold === "string" && JOB_ID.test(hold))
        return stopJob(jobs, task, hold);
      return programs
        .tell()
        .then(() => askApp("host:command", { task, callId: randomUUID(), ...command, message }));
    },
  };
  /** The computer whose window the captain last used the task's page in, when not this one. */
  const pickers = new Map<string, string>();
  const picker = (task: string) => {
    const window = pickers.get(task);
    const pick: FilePicker = (from, request) => askApp("host:pick", { deviceId: from, request });
    return window === undefined ? undefined : { deviceId: window, ask: pick };
  };
  const { host: pages } = parts.browser;
  const taskBrowsers = await openHostTaskBrowsers(
    {
      ...parts.browser,
      ...(pages
        ? {
            host: {
              ...pages,
              chooseFiles: ({ multiple }) => askApp("host:choose-files", { multiple }),
              openApp: async (url) => void (await askApp("host:open-app", { url })),
            },
          }
        : {}),
      binDir: parts.binDir,
      version: parts.version,
      keysDir: folder.places.taskChannel,
      signInsDir: paths.webSignInsDir,
      homeKeyFile: join(folder.dir, "home-browser-engine.json"),
      evidenceDir: (task) => tasks.folders(task).evidence,
      // The home's own folder of the task, where its stops and kept page already are.
      taskFolder: (task) => join(paths.crewmatesDir, task),
      heldTasks: () => tasks.list(),
      workingCopy: (task) => tasks.folders(task).work,
      answering: (shell) => jobs.answering(shell),
      shellGroups: programs.shellGroups,
      // Said once, while an app is there: the next fact or picture says it whole.
      tell: (channel, args) =>
        linked() ? ask(channel, args) : Promise.reject(new Error("No app is there to hear it.")),
      ask,
      homeChanges: place.homeChanges,
      log: (line) => log(`browser: ${line}`),
    },
    { counted: place.counted, relay },
    picker,
  );
  const { computer: browsers } = taskBrowsers;
  const retold = setInterval(() => taskBrowsers.tellChanged(), RETELL_MS);
  const openPage = async ({ task, page, here, dialogs }: OpenPageAsk) => {
    const captainAt = () => browsers.browsers.captainAt(task, here, dialogs === true);
    captainAt();
    const opened = await browsers.browsers.openPage(task, page);
    // A browser the press started is new: it learns where the captain sits now.
    captainAt();
    return opened;
  };
  /** As the app last read it: each open names it, and a session reads it as it opens. */
  let keeps = false;
  keepConversationsWhen(() => keeps);
  const claudeFolders = claudeFoldersHere(dataDir, defaultClaudeConfigDir);
  const tokenDir = installedTokenFolder(packaged);
  const told = Object.fromEntries(
    ACCOUNT_NEWS.map((name) => [
      name,
      (...args: unknown[]) =>
        void askApp("host:note", { note: "account", told: name, args }).catch(() => undefined),
    ]),
  );
  const claude = createClaudeSessionFactory({
    configDir: defaultClaudeConfigDir(),
    configDirOf: claudeFolders.folderOf,
    loginFolders: claudeFolders.all,
    clock: ticker,
    runBash: (input) => jobs.run(input),
    env: () => hostEnv(PLACED_CLAUDE_ENV),
    ...told,
    setupToken: (accountId) =>
      accountSessionToken({
        accountId,
        route: setupTokenRoute(),
        readRunToken: () => readSetupToken(),
        commandSet: tokenCommandSet,
        // Read from the file itself, as the app reads it: no token passes between the two.
        fileToken: async (id) => {
          const marker = readSetupTokenMarker(join(dataDir, "accounts", CLAUDE_PROVIDER_ID, id));
          return marker && tokenDir ? readAccountSetupToken(tokenDir, marker.file) : undefined;
        },
      }),
    log: (line) => log(`claude: ${line}`),
    ...claudePersonSetupDeps(),
    ...(standIns.claudePolicy
      ? { resolveWorkSettings: resolvePlacedClaudePolicyFixture(standIns.claudePolicy) }
      : {}),
    ...claudeReportingDeps(),
  });
  const factories: Partial<SessionFactories> = {
    claude: {
      ...claude,
      open: (spec) => {
        const named = place.named(spec.owner);
        keeps = named?.keeps === true;
        // Its pushes may move what it made through the app's endpoint or an earlier host's.
        if (named?.created) git.endpoint.carryCreated(spec.owner, named.created);
        return claude.open(fitted(spec, named, askApp));
      },
    },
  };
  const stopCalls = sendTaskCallsHome(
    (channel, args) => ask(channel, args),
    () => place.homeChanges(),
  );
  const session: HostWork["session"] = {
    factories,
    // The very account the home books its turns to, never another that serves the model.
    bind: async (binding) => {
      if (binding.backend !== "claude")
        throw new Error("A crew host holds no conversation but Claude's.");
      if (!binding.accountId) throw new Error("The app named no account for this conversation.");
      return { backend: "claude", accountId: binding.accountId };
    },
    accounts: {
      of: (binding) => binding.accountId,
      // The home chose it by its own rules, and records what its turns meet.
      allows: async () => true,
      noteCutOff: () => {},
    },
    commands: {
      keepsBrowserEngine: browsers.keepsBrowserEngine(),
      grant: (task, tools) => browsers.grant(task, tools),
      grantAppTools: (task, appTools, appHome) => browsers.grantAppTools(task, appTools, appHome),
      close: (task) => browsers.close(task),
      pageKeys: browsers.browsers.pageKeys,
    },
    commandFolders: [parts.binDir],
    runningJobCount: (task) => jobs.runningJobCount(task),
    runningOutputs: (task) => jobs.runningOutputs(task),
    killJobs: (task) => jobs.killForOwner(task),
    claudeConfigDirs: claudeFolders.all,
    protectedPlaces: protectedPlaces({
      userData: dataDir,
      home: hostEnv().HOME ?? homedir(),
    }),
    ...parts.probes,
    counted: place.counted,
    toolsOf: (task) => toolsOf(task, askApp),
  };
  return {
    session,
    attach: (made) => {
      host = made;
    },
    greeted: () => programs.greeted(),
    working: (task) => jobs.hasRunningJobs(task),
    away: () => browsers.dropped(),
    order: (channel, args) => {
      if (channel !== OPEN_PAGE && !isBrowserOrderChannel(channel)) return undefined;
      const [asked] = args as [({ task?: string } & { picker?: string })?];
      if (asked?.task === undefined) return browsers.answer(channel, args);
      const { picker: from, ...fields } = asked;
      if (from === undefined) pickers.delete(asked.task);
      else pickers.set(asked.task, from);
      return channel === OPEN_PAGE
        ? openPage(fields as OpenPageAsk)
        : browsers.answer(channel, [fields]);
    },
    letGo: (task) => {
      pickers.delete(task);
      taskBrowsers.letGo(task);
      programs.forget(task);
    },
    close: async () => {
      stopCalls();
      clearInterval(retold);
      programs.close();
      browsers.closeAll();
      jobs.disposeAll();
      git.close();
      ticker.stop();
      shareStores(undefined);
    },
  };
}

/** A background job of the task's own here, stopped as its load command asks. */
async function stopJob(jobs: JobManager, task: string, hold: string): Promise<OpAnswer> {
  const job = await jobs.stopOwned(task, hold);
  if (job) return { data: { job } };
  return {
    // i18n-exempt: a refusal the crewmate's command reads, served to a model in English
    text: `This task has no running background job ${hold}; nothing was stopped.`,
    refused: "refused",
  };
}

/** The home's own instructions and stamp, and what it chose for the shell, over what this process made. */
function fitted(spec: SessionSpec, named: OpenedHere | undefined, askApp: AskApp): SessionSpec {
  if (!named || spec.shape.turns !== "rolling") return spec;
  const { shape } = spec;
  const env = {
    ...spec.shell?.env,
    ...named.env,
    // Its commands wait through a start of the app, which no limit of the launcher's may cut.
    [AXI_ANSWER_TIME_ENV]: String(COMMAND_WAIT_S),
    // A new task's shell is not inside the program that started the app.
    ...(named.spec.load ? { INFINITARY_LOAD_HOLD: "" } : {}),
  };
  return {
    ...spec,
    instructions: { base: named.spec.instructions },
    shape: {
      ...shape,
      record: { ...shape.record, ...(named.stamp ? { stamp: named.stamp } : {}) },
    },
    ...(spec.fenced ? {} : { shell: { ...spec.shell, env, path: spec.shell?.path ?? [] } }),
    ...(spec.hooks && named.hookCopies
      ? { hooks: { ...spec.hooks, context: { ...spec.hooks.context, copies: named.hookCopies } } }
      : {}),
    ...(named.edits
      ? {
          edits: (path) =>
            void askApp("host:note", { note: "edit", task: spec.owner, path }).catch(
              () => undefined,
            ),
        }
      : {}),
  };
}

/** Above any time the host itself lets a command take, whose bound stands still while no app is there. */
const COMMAND_WAIT_S = 24 * 60 * 60;

/** The crewmate's tools that run in the app: each is a panel of the app's or spends an account's allowance. */
const IN_APP = new Set<string>(
  [...Object.keys(HOME_ONLY_TOOLS), ...Object.keys(RUN_THERE_TOOLS)].filter(
    (name) => name !== CREW_GUIDE_TOOL_NAME,
  ),
);

export const runsInApp = (tool: string): boolean => IN_APP.has(tool);

function toolsOf(task: string, askApp: AskApp): readonly CrewmateTool[] {
  return CREWMATE_TOOLS.map(
    (tool): CrewmateTool =>
      runsInApp(tool.name)
        ? {
            ...tool,
            bind: () =>
              boundTool({
                name: tool.name,
                label: tool.label,
                description: tool.description,
                parameters: tool.parameters,
                run: (args, signal) =>
                  askApp(
                    "host:tool",
                    { task, callId: randomUUID(), name: tool.name, args: args as object },
                    signal,
                  ),
              }),
          }
        : tool,
  );
}
