import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { HERE } from "@shared/deviceNames";
import * as m from "@shared/i18n/messages.generated";
import { isRecord } from "../acp/acpConnection";
import { modelChoiceOf, type OfferedModel, updatedModelChoice } from "../acp/acpReading";
import { hostEnv } from "../hostEnv";
import { openOpencodeConnection, startOpencode } from "./acpWords";
import { openCodeFolder, opencodeLaunchEnv, writeOpenCodeConfig } from "./opencodeIsolation";
import { allowedOffered, OPENCODE_FREE_MODELS, wireOpenCodeModelId } from "./opencodeModels";
import { defaultOpenCodeProgram, type OpenCodeProgram } from "./opencodeSession";
import { clearSavedSignIns } from "./opencodeSignIns";

/** A program check asks nothing and takes at most this long in all. */
export const PROGRAM_CHECK_MS = 20_000;

export type ProgramCheck = {
  version: string;
  offered: OfferedModel[];
  allowed: ReturnType<typeof allowedOffered>;
};

/**
 * Asks the installed OpenCode what it offers, with no prompt: initialize,
 * a session with no tools, a model set, then close. The program runs on the same settings
 * file a session writes, in a scratch folder removed however the check ends.
 */
export async function checkOpenCodeProgram(deps: {
  folder: string;
  program?: OpenCodeProgram;
  env?: () => NodeJS.ProcessEnv;
  clientVersion?: string;
}): Promise<ProgramCheck> {
  const deadline = Date.now() + PROGRAM_CHECK_MS;
  const left = () => Math.max(1, deadline - Date.now());
  const scratch = mkdtempSync(join(deps.folder, "check-"));
  try {
    const folder = openCodeFolder(scratch);
    writeOpenCodeConfig(folder, OPENCODE_FREE_MODELS[0]?.id ?? "");
    const env = opencodeLaunchEnv(deps.env?.() ?? hostEnv(), folder);
    const program = (deps.program ?? defaultOpenCodeProgram)(env);
    if (!program) throw new Error(m.accountsOpenCodeMissing({ here: HERE.this }));
    const { clientVersion } = deps;
    await clearSavedSignIns({
      folder,
      program,
      env,
      cwd: scratch,
      clientVersion,
      waitMs: left(),
    });
    const acp = openOpencodeConnection(
      { command: program.command, args: program.args, cwd: scratch, env },
      async () => ({ outcome: { outcome: "cancelled" } }),
    );
    // The latest list in line order: the first can be short of what the
    // program offers next.
    let offered: OfferedModel[] = [];
    const note = (choice: { offered: OfferedModel[] } | undefined) => {
      if (choice && choice.offered.length > 0) offered = choice.offered;
    };
    acp.onNotification((method, params) => {
      if (method !== "session/update" || !isRecord(params) || !isRecord(params.update)) return;
      note(updatedModelChoice(params.update));
    });
    try {
      const info = await startOpencode(acp, clientVersion, left());
      const opened = await acp.request(
        "session/new",
        { cwd: scratch, mcpServers: [] },
        left(),
        (reply) => note(modelChoiceOf(reply)),
      );
      const sessionId =
        isRecord(opened) && typeof opened.sessionId === "string" ? opened.sessionId : undefined;
      if (sessionId) {
        const choice = modelChoiceOf(opened);
        const value = choice.current ?? wireOpenCodeModelId(allowedOffered(offered)[0]?.id ?? "");
        // A round trip after the first list, so one sent right behind it is read.
        await acp
          .request(
            "session/set_config_option",
            { sessionId, configId: choice.configId ?? "model", value },
            left(),
            (reply) => note(modelChoiceOf(reply)),
          )
          .catch(() => undefined);
        await acp.request("session/close", { sessionId }, left()).catch(() => undefined);
      }
      const allowed = allowedOffered(offered);
      if (allowed.length === 0) throw new Error(m.accountsOpenCodeNoModel());
      const agent = isRecord(info.agentInfo) ? info.agentInfo : {};
      return { version: String(agent.version), offered, allowed };
    } finally {
      await acp.close(500);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
