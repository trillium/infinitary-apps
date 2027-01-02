import { z } from "zod";

/**
 * Fork: what the connected service's tools share (docs/connector.md, "The
 * tools"): the input shapes more than one tool takes, and the limits more
 * than one keeps.
 */

/** The rows one list answers; a longer list answers a multiple of it. */
export const ROWS = 40;
/** The longest a firstmate or screens call waits for something new before it answers, in seconds. */
export const CALL_WAIT_SECONDS = 50;

export const text = (max = 20_000) => z.string().min(1).max(max);
export const answer = z.strictObject({
  name: z.string().min(1).max(128),
  values: z.array(z.string().max(4000)).max(100),
  written: z.string().max(20_000).optional(),
});
/** These caps count characters after the request is parsed, 700,000 together for the pictures and files of one press. The real limit is the door's 1,048,576 bytes on the URL-encoded body (src/core/axi/channel.ts), which escaping can inflate past the caps; a press over it is answered "too long" by the launcher. */
const IMAGES_BYTES = 400_000;
const FILES_CHARS = 300_000;
const file = z.strictObject({ name: z.string().max(120), text: z.string().max(FILES_CHARS) });
const image = z.strictObject({
  mimeType: z.enum(["image/png", "image/jpeg", "image/gif", "image/webp"]),
  data: z.string().min(1).max(IMAGES_BYTES),
  name: z.string().max(120).optional(),
});
// i18n-exempt: served to a connected program, which reads English
export const images = z
  .array(image)
  .max(4)
  .refine((all) => all.reduce((sum, one) => sum + one.data.length, 0) <= IMAGES_BYTES, {
    message: `pictures together may be ${IMAGES_BYTES} characters of base64 at most, so the request fits the door`,
  });
// i18n-exempt: served to a connected program, which reads English
export const files = z
  .array(file)
  .max(8)
  .refine((all) => all.reduce((sum, one) => sum + one.text.length, 0) <= FILES_CHARS, {
    message: `files together may be ${FILES_CHARS} characters at most, so the request fits the door`,
  });
