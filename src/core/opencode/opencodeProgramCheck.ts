import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HERE } from "@shared/deviceNames";
import * as m from "@shared/i18n/messages.generated";
import { isRecord } from "../acp/acpConnection";
import { modelChoiceOf, type OfferedModel, versionAtLeast, versionOf } from "../acp/acpReading";
import { hostEnv } from "../hostEnv";
import { openOpencodeConnection } from "./acpWords";
import { openCodeFolder, opencodeLaunchEnv } from "./opencodeIsolation";
import { allowedOffered } from "./opencodeModels";
import { defaultOpenCodeProgram, OPENCODE_OLDEST, type OpenCodeProgram } from "./opencodeSession";
import { clearSavedSignIns } from "./opencodeSignIns";

/** A program check asks nothing and waits at most this long. */
export const PROGRAM_CHECK_MS = 20_000;

const ACP_PROTOCOL_VERSION = 1;

export type ProgramCheck = {
  version: string;
  offered: OfferedModel[];
  allowed: ReturnType<typeof allowedOffered>;
};

/**
 * Asks the installed OpenCode what it offers, with no prompt: initialize,
 * a session with no tools, then close. Twenty seconds, then the program stops.
 */
export async function checkOpenCodeProgram(deps: {
  folder: string;
  program?: OpenCodeProgram;
  env?: () => NodeJS.ProcessEnv;
  clientVersion?: string;
}): Promise<ProgramCheck> {
  const scratch = mkdtempSync(join(deps.folder, "check-"));
  const folder = openCodeFolder(scratch);
  const env = opencodeLaunchEnv(deps.env?.() ?? hostEnv(), folder);
  const program = (deps.program ?? defaultOpenCodeProgram)(env);
  if (!program) throw new Error(m.accountsOpenCodeMissing({ here: HERE.this }));
  await clearSavedSignIns({ folder, program, env, cwd: scratch, waitMs: PROGRAM_CHECK_MS });
  const acp = openOpencodeConnection(
    { command: program.command, args: program.args, cwd: scratch, env },
    async () => ({ outcome: { outcome: "cancelled" } }),
  );
  try {
    const info = await acp.request(
      "initialize",
      {
        protocolVersion: ACP_PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
        },
        clientInfo: { name: "infinitary", version: deps.clientVersion ?? "0" },
      },
      PROGRAM_CHECK_MS,
    );
    const agentInfo = isRecord(info) && isRecord(info.agentInfo) ? info.agentInfo : {};
    const version = versionOf(agentInfo.version);
    if (!version || !versionAtLeast(version, OPENCODE_OLDEST)) {
      throw new Error(
        m.accountsOpenCodeTooOld({ here: HERE.this, version: OPENCODE_OLDEST.join(".") }),
      );
    }
    const opened = await acp.request(
      "session/new",
      { cwd: scratch, mcpServers: [] },
      PROGRAM_CHECK_MS,
    );
    const sessionId =
      isRecord(opened) && typeof opened.sessionId === "string" ? opened.sessionId : undefined;
    const offered = modelChoiceOf(opened).offered;
    if (sessionId) {
      await acp.request("session/close", { sessionId }, PROGRAM_CHECK_MS).catch(() => undefined);
    }
    const allowed = allowedOffered(offered);
    if (allowed.length === 0) throw new Error(m.accountsOpenCodeNoModel());
    return {
      version: typeof agentInfo.version === "string" ? agentInfo.version : version.join("."),
      offered,
      allowed,
    };
  } finally {
    await acp.close(500);
    rmSync(scratch, { recursive: true, force: true });
  }
}
