/**
 * A session sidecar line saying which guidance a conversation's crewmate
 * knows: the stamp its client started on, written at its first attach, or the
 * stamp a note told it of after an update kept the conversation
 * (`src/core/claude/fork_keptConversation.ts`). The next update is compared
 * with the newest one, so a note names what moved since the crewmate was last
 * told, once. A build from before conversations were kept reads past it.
 */
export type KeptRecord = {
  kind: "kept";
  at: number;
  /** How many changes a kept conversation cannot live with (`UNLIVABLE_CHANGES`) the build that wrote it carried. */
  epoch: number;
  prompt_sha: string;
  tools_sha: string;
  tool_shas?: Record<string, string>;
  build?: string;
};
