import { HERE } from "@shared/deviceNames";
import * as m from "@shared/i18n/messages.generated";
import {
  AcpConnection,
  type AcpLaunch,
  type AcpRequestHandler,
  type AcpWords,
  isRecord,
} from "../acp/acpConnection";
import { versionAtLeast, versionOf } from "../acp/acpReading";

/** What the shared ACP connection tells when `opencode` stops or refuses without words of its own. */
export const OPENCODE_ACP_WORDS: AcpWords = {
  stopped: () => m.accountsOpenCodeStopped(),
  stoppedSaying: (detail) => m.accountsOpenCodeStoppedSaying({ detail }),
  refused: () => m.accountsOpenCodeStopped(),
};

/** A connection to `opencode acp`, told with OpenCode's words. */
export function openOpencodeConnection(
  launch: Omit<AcpLaunch, "words">,
  onRequest: AcpRequestHandler,
): AcpConnection {
  return new AcpConnection({ ...launch, words: OPENCODE_ACP_WORDS }, onRequest);
}

/** The oldest OpenCode this backend runs. */
export const OPENCODE_OLDEST = [2, 5, 1] as const;

/** Initializes the program and refuses one older than `OPENCODE_OLDEST`; answers its initialize result. */
export async function startOpencode(
  acp: AcpConnection,
  clientVersion: string | undefined,
  waitMs: number,
): Promise<Record<string, unknown>> {
  const info = await acp.request(
    "initialize",
    {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: "infinitary", version: clientVersion ?? "0" },
    },
    waitMs,
  );
  const agent = isRecord(info) && isRecord(info.agentInfo) ? info.agentInfo : {};
  const version = versionOf(agent.version);
  if (!version || !versionAtLeast(version, OPENCODE_OLDEST)) {
    throw new Error(
      m.accountsOpenCodeTooOld({ here: HERE.this, version: OPENCODE_OLDEST.join(".") }),
    );
  }
  return isRecord(info) ? info : {};
}
