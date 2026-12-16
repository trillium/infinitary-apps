import * as m from "@shared/i18n/messages.generated";
import {
  AcpConnection,
  type AcpLaunch,
  type AcpRequestHandler,
  type AcpWords,
} from "../acp/acpConnection";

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
