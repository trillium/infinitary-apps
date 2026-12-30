/** What publishing a fork build's release did: it sent the release, or the fork already had it. */
export type PublishOutcome = "published" | "present";
/** The forge tools' answer: the HTTP status line and the body fields the step reads. */
export function parseForgeAnswer(text: string): {
  status: number;
  sha: string | undefined;
  type: string | undefined;
};
/** Publishes the release of the bundle at `app`; throws with the reason when it is refused. */
export function publish(options: {
  app: string;
  repo: string;
  remote: string;
  fork: string;
  forgeRunner: string;
  phoneRecord?: string;
  allowance?: string;
  stage?: string;
  log: (line: string) => void;
}): PublishOutcome;
