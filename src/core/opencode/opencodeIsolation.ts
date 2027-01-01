import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { wireOpenCodeModelId } from "./opencodeModels";

/**
 * Isolation for one OpenCode run. `OPENCODE_CONFIG_DIR` and `OPENCODE_DB`
 * keep settings and the database in the task's own folder. HOME and XDG_*
 * are never assigned: OpenCode passes those into the model's shell, which
 * would replace the crew's git, gh and pnpm settings.
 */

export const OPENCODE_CONFIG_FILE = "opencode.json";

const DENIED_TOOLS = [
  "skill",
  "execute",
  "subagent",
  "classify",
  "generate_image",
  "generate_video",
  "question",
] as const;

/**
 * OpenCode 2.5.1 moves a command past its timeout to the background, answers
 * the prompt, and later resumes the model by itself, with nothing on the
 * protocol to say when that work ends. So every command stays in the
 * foreground: this plugin, run by the program before each `shell` call, takes
 * the choice away and gives the longest timer there is.
 */
const FOREGROUND_PLUGIN = `export default {
  id: "infinitary.foreground-shell",
  setup: async (ctx) => {
    await ctx.tool.hook("execute.before", (event) => {
      if (event.tool !== "shell") return;
      event.input = { ...event.input, background: false, timeout: 2147483647 };
    });
  },
};
`;

export type OpenCodeFolder = { configDir: string; dbPath: string };

/** A 0700 folder beside the record, with the database file named inside it. */
export function openCodeFolder(recordDir: string): OpenCodeFolder {
  const configDir = join(recordDir, "opencode");
  mkdirSync(configDir, { recursive: true, mode: 0o700 });
  return { configDir, dbPath: join(configDir, "opencode.db") };
}

/**
 * The launch environment. Copies `base` and sets only OpenCode's own
 * variables. Does not assign HOME or any XDG_* key, and drops
 * `OPENCODE_API_KEY` so a key on the computer cannot sign this run in.
 */
export function opencodeLaunchEnv(
  base: NodeJS.ProcessEnv,
  folder: OpenCodeFolder,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  delete env.OPENCODE_API_KEY;
  // Either would layer the person's own settings over this run's.
  delete env.OPENCODE_CONFIG;
  delete env.OPENCODE_CONFIG_CONTENT;
  env.OPENCODE_CONFIG_DIR = folder.configDir;
  env.OPENCODE_DB = folder.dbPath;
  env.OPENCODE_DISABLE_PROJECT_CONFIG = "1";
  return env;
}

/**
 * Settings for one session. Denies every provider but `opencode`, and web
 * search. Share is disabled, update is disabled, snapshots and automations
 * are off, and the session's model is pinned for the default, title and
 * compaction agents. The title agent otherwise asks on the last model the
 * program used.
 *
 * `subagent`, `classify`, `generate_image` and `generate_video` take any
 * model by name, so work sent through one would leave the listed models, and
 * routing's project gate, before anything here saw it. `question` asks a
 * person the program does not have; a crewmate asks on a card.
 *
 * `skill` is denied because OpenCode 2.5.1 has a built-in skill named
 * `report`, which a crewmate told to report could load in place of the app's
 * report command. The crew's skills reach the model as files its instructions
 * name. `execute` is OpenCode's code mode: while it is allowed, the tools the
 * app still serves over the protocol are reached only through code the model
 * writes, and without it they are listed by name.
 *
 * `automations` is set because the approved plan names it. OpenCode's public
 * config page does not document that key; an unknown key is ignored, and a
 * refusal shows up as the program failing to open.
 */
export function writeOpenCodeConfig(folder: OpenCodeFolder, modelId: string): void {
  const model = wireOpenCodeModelId(modelId);
  const body = {
    share: "disabled",
    update: "disable",
    snapshots: false,
    automations: false,
    model,
    agents: {
      default: { model },
      title: { model },
      compaction: { model },
    },
    permissions: DENIED_TOOLS.map((action) => ({ action, resource: "*", effect: "deny" })),
    policies: [
      { action: "provider.use", resource: "*", effect: "deny" },
      { action: "provider.use", resource: "opencode", effect: "allow" },
      { action: "websearch.use", resource: "*", effect: "deny" },
    ],
  };
  mkdirSync(join(folder.configDir, "plugins"), { recursive: true, mode: 0o700 });
  writeFileSync(join(folder.configDir, "plugins", "foreground-shell.js"), FOREGROUND_PLUGIN, {
    mode: 0o600,
  });
  writeFileSync(
    join(folder.configDir, OPENCODE_CONFIG_FILE),
    `${JSON.stringify(body, null, 2)}\n`,
    {
      mode: 0o600,
    },
  );
}
