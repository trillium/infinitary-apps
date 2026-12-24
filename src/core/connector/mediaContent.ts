import { CARD_MEDIA_TYPES } from "@shared/cardPictures";
import { ToolRefused } from "./toolRefusals";

/** One item of an MCP tool result's content (the 2025-06-18 schema's text, image, audio and embedded resource). */
export type McpContent =
  | { type: "text"; text: string }
  | { type: "image" | "audio"; data: string; mimeType: string }
  | {
      type: "resource";
      resource: { uri: string; mimeType: string; blob: string };
    };

/** A tool's answer that is MCP content as it stands, such as a picture a client shows, never JSON text. */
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

/** How much of a recording or a file one card_media read answers by default, under the door's piece of 1 MiB. */
const MEDIA_PIECE = 1_000_000;

const AUDIO_TYPES: readonly string[] = [
  CARD_MEDIA_TYPES.m4a,
  CARD_MEDIA_TYPES.mp3,
  CARD_MEDIA_TYPES.wav,
];

/**
 * A recording's or a file's piece as MCP content: a whole GIF or sound clip
 * as the client shows it, anything else or any part as an embedded resource
 * with a line giving its size and where the next part starts.
 */
function pieceContent(
  uri: string,
  mimeType: string,
  piece: { data: string; offset: number; size: number },
  more: Record<string, unknown> = {},
): ToolContent {
  const length = Buffer.byteLength(piece.data, "base64");
  const whole = piece.offset === 0 && length >= piece.size;
  const next = piece.offset + length;
  const about = {
    ...more,
    size: piece.size,
    offset: piece.offset,
    length,
    ...(next < piece.size ? { next } : {}),
  };
  if (whole && mimeType === CARD_MEDIA_TYPES.gif)
    return new ToolContent([{ type: "image", data: piece.data, mimeType }]);
  if (whole && AUDIO_TYPES.includes(mimeType))
    return new ToolContent([{ type: "audio", data: piece.data, mimeType }]);
  return new ToolContent([
    { type: "resource", resource: { uri, mimeType, blob: piece.data } },
    { type: "text", text: JSON.stringify(about) },
  ]);
}

/**
 * `card_media`'s answer once its scope is checked (docs/connector.md, "The
 * tools"): a picture as an image, a recording's or a file's piece as
 * `pieceContent` gives it.
 */
export async function cardMediaContent(
  dispatch: (channel: string, args: unknown[]) => Promise<unknown>,
  input: { kind: string; id: string; name?: string; offset?: number; length?: number },
): Promise<ToolContent> {
  if (input.kind === "picture") {
    const picture = (await dispatch("inf:cards:picture", [input.id])) as {
      contentType: string;
      data: string;
    };
    return new ToolContent([{ type: "image", data: picture.data, mimeType: picture.contentType }]);
  }
  if (input.kind === "media") {
    const piece = (await dispatch("inf:cards:media", [
      input.id,
      input.offset ?? 0,
      input.length ?? MEDIA_PIECE,
    ])) as { contentType: string; size: number; data: string };
    return pieceContent(`infinitary://media/${encodeURIComponent(input.id)}`, piece.contentType, {
      data: piece.data,
      offset: input.offset ?? 0,
      size: piece.size,
    });
  }
  if (!input.name)
    // i18n-exempt: read by the connected program, never shown to a person
    throw new ToolRefused("A file is read by its card id as id and its name as name");
  const piece = (await dispatch("inf:cards:file", [input.id, input.name, input.offset ?? 0])) as {
    name: string;
    bytes: number;
    sha256: string;
    offset: number;
    data: string;
  };
  return pieceContent(
    `infinitary://card/${encodeURIComponent(input.id)}/file/${encodeURIComponent(input.name)}`,
    "application/octet-stream",
    { data: piece.data, offset: piece.offset, size: piece.bytes },
    { name: piece.name, sha256: piece.sha256 },
  );
}
