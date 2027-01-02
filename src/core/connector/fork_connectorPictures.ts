import { isAbsolute } from "node:path";
import { TURN_IMAGE_MAX_BYTES, TURN_IMAGES_MAX, type TurnImage } from "@shared/cards";
import { z } from "zod";
import { importChosenFile } from "../attachments";
import { ToolRefused } from "./toolRefusals";

/**
 * Fork: the pictures a connected program hands a tool (docs/connector.md,
 * "Pictures"), one shape for every tool that takes them. A picture comes
 * whole as base64, or by the path of a file on the first mate's computer,
 * which is how one too large for the door's request travels.
 */

/** Counts characters after the request is parsed: with `FILES_CHARS` in connectorTools.ts it keeps one call inside the door's 1,048,576 bytes on the URL-encoded body (src/core/axi/channel.ts), which escaping can inflate past both. */
const IMAGES_CHARS = 400_000;
const FILE_MB = TURN_IMAGE_MAX_BYTES / (1024 * 1024);

const name = z.string().max(120).optional();
const sentPicture = z.strictObject({
  mimeType: z.enum(["image/png", "image/jpeg", "image/gif", "image/webp"]),
  data: z.string().min(1).max(IMAGES_CHARS),
  name,
});
const filePicture = z.strictObject({ path: z.string().min(1).max(4096), name });

export const images = z
  .array(
    z.union([sentPicture, filePicture], {
      // i18n-exempt: answered to the connected program, never shown to a person
      error: `is a picture as { mimeType, data } with at most ${IMAGES_CHARS} characters of base64, or as { path }; a larger picture goes by path`,
    }),
  )
  .max(TURN_IMAGES_MAX)
  .refine(
    (all) =>
      all.reduce((sum, one) => sum + ("data" in one ? one.data.length : 0), 0) <= IMAGES_CHARS,
    {
      // i18n-exempt: answered to the connected program, never shown to a person
      message: `pictures together may be ${IMAGES_CHARS} characters of base64 at most, so the request fits the door; a larger one goes by path`,
    },
  )
  .describe(
    `Up to ${TURN_IMAGES_MAX} pictures (PNG, JPEG, GIF or WebP), each { mimeType, data } in base64, ${IMAGES_CHARS} characters together, or { path }: the absolute path of a picture file of at most ${FILE_MB} MB on the first mate's computer`,
  );

type AskedPicture = z.infer<typeof images>[number];

async function pictureAt(asked: z.infer<typeof filePicture>): Promise<TurnImage> {
  const read = isAbsolute(asked.path) ? await importChosenFile(asked.path) : undefined;
  if (read?.kind !== "image")
    // One refusal for every reason, so a path tells a program nothing about a file that is no picture.
    throw new ToolRefused(
      // i18n-exempt: answered to the connected program, never shown to a person
      `Nothing was sent. No picture could be read at ${asked.path}: path is the absolute path, on the first mate's computer, of a PNG, JPEG, GIF or WebP file of at most ${FILE_MB} MB, not a link to one`,
    );
  return {
    mimeType: read.mimeType,
    data: Buffer.from(read.data).toString("base64"),
    name: (asked.name ?? read.name).slice(0, 120),
  };
}

/**
 * A tool's parsed input with each picture named by its path read in, so every
 * tool runs on pictures alone. A program limited to one project names no
 * path: it may see that project's cards, never the computer's files.
 */
export async function withPicturesRead(
  input: unknown,
  service: string,
  limited: boolean,
): Promise<unknown> {
  const asked = (input as { images?: AskedPicture[] }).images;
  if (!asked) return input;
  if (limited && asked.some((one) => "path" in one))
    // i18n-exempt: answered to the connected program, never shown to a person
    throw new ToolRefused(
      `Nothing was sent. ${service} is limited to one project, so it reads no file on this computer; give each picture as mimeType and data`,
    );
  return {
    ...(input as object),
    images: await Promise.all(asked.map((one) => ("path" in one ? pictureAt(one) : one))),
  };
}
