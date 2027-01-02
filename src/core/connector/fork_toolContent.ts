/** One item of an MCP tool result's content (the 2025-06-18 schema's text, image, audio and embedded resource). */
export type McpContent =
  | { type: "text"; text: string }
  | { type: "image" | "audio"; data: string; mimeType: string }
  | {
      type: "resource";
      resource: { uri: string; mimeType: string; blob: string };
    };

/**
 * A tool's answer that is MCP content as it stands, such as a picture a
 * client shows, never JSON text.
 *
 * Its own file because the connector, the answer page and the tool calls page
 * tell one by its class: a rebuilt tool layer takes this class from the
 * running app (`fork_toolLayerShares.ts`), so a picture it answers still
 * reaches the client as one.
 */
export class ToolContent {
  constructor(readonly content: McpContent[]) {}

  /**
   * The content as the tool calls page keeps it, each item's bytes left out
   * and only its type named (docs/tool-activity.md, "What a call keeps").
   */
  withoutBytes(): unknown[] {
    return this.content.map((one) => {
      if (one.type === "text") return one;
      if (one.type === "resource")
        return {
          type: one.type,
          resource: { uri: one.resource.uri, mimeType: one.resource.mimeType },
        };
      return { type: one.type, mimeType: one.mimeType };
    });
  }

  /** How many pictures it shows the client. */
  get pictures(): number {
    return this.content.filter((one) => one.type === "image").length;
  }
}
