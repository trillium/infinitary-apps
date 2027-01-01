import type { BoundTool } from "../session/tools";

/**
 * The bound tools each of the app's tool servers was built from
 * (`claudeToolServer`), by the server: a kept conversation's attach adds the
 * tools its client recorded to them (`fork_keptConversation.ts`).
 */
export const servedTools = new WeakMap<object, { tools: readonly BoundTool[]; whole?: number }>();
