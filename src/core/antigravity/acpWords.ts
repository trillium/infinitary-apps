import * as m from "@shared/i18n/messages.generated";
import {
  AcpConnection,
  type AcpLaunch,
  type AcpRequestHandler,
  type AcpWords,
} from "../acp/acpConnection";

/** What the shared ACP connection tells when `agy` stops or refuses without words of its own. */
export const ANTIGRAVITY_ACP_WORDS: AcpWords = {
  stopped: () => m.accountsAntigravityStopped(),
  stoppedSaying: (detail) => m.accountsAntigravityStoppedSaying({ detail }),
  // i18n-exempt: an error's message standing in for the program's own refusal words
  refused: () => "Antigravity refused the request.",
};

export type { AcpConnection };

/** A connection to `agy`, told with Antigravity's words. */
export function openAgyConnection(
  launch: Omit<AcpLaunch, "words">,
  onRequest: AcpRequestHandler,
): AcpConnection {
  return new AcpConnection({ ...launch, words: ANTIGRAVITY_ACP_WORDS }, onRequest);
}
