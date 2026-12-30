/**
 * A tool's answer with pictures: the connector serves `value` as its text,
 * as every answer, and each picture as an image beside it, which an MCP
 * program reads as a picture rather than as base64 words.
 *
 * Its own file because the connector tells one by its class: a rebuilt tool
 * layer takes this class from the running app (`fork_toolLayerShares.ts`),
 * so an answer it makes is still one the app recognises.
 */
export class PicturedAnswer {
  constructor(
    readonly value: unknown,
    readonly pictures: readonly { mimeType: string; data: string }[],
  ) {}
}
