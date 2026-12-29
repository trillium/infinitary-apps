import { TURN_IMAGE_MAX_BYTES } from "@shared/cards";
import type { ScreenPicture } from "@shared/channels/ownWindow";
import { SCREEN_PICTURE_LONGEST } from "@shared/screens";
import { type NativeImage, nativeImage, type WebContents } from "electron";
import { drawnPicture } from "../host/panelCapture";
import { CaptureDeadline } from "../host/panelCaptureWait";
import { WINDOW_PICTURE_WORDS } from "./windowScreens";

/** JPEG's quality, out of 100, for a window too detailed for its PNG to ride a message. */
const JPEG_QUALITY = 85;

/**
 * How long a window has to draw its picture, in milliseconds: inside the
 * core's 10 seconds for the whole answer (`PICTURE_WAIT_MS`), so the window
 * says why itself.
 */
const DRAW_WAIT_MS = 8_000;

/**
 * Chromium attaches one debugger at a time to a page: a second picture of
 * the same window waits for the first instead of failing.
 */
const taking = new WeakMap<WebContents, Promise<unknown>>();

/**
 * A picture of what the window `contents` draws now (docs/screens.md, "A
 * picture of a screen"): the frame it draws after the ask, never an earlier
 * one, scaled so its longer side is at most `SCREEN_PICTURE_LONGEST`, as a
 * PNG, or a JPEG when the PNG would not fit a message's picture.
 */
export function windowPicture(contents: WebContents): Promise<ScreenPicture> {
  const next = (taking.get(contents) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => take(contents));
  taking.set(contents, next);
  return next;
}

async function take(contents: WebContents): Promise<ScreenPicture> {
  if (contents.isDestroyed()) throw new Error(WINDOW_PICTURE_WORDS.closed);
  // Open developer tools hold the page's one debugger, so the frame the
  // window drew last is the nearest picture there is.
  const drawn = contents.isDevToolsOpened()
    ? await contents.capturePage()
    : nativeImage.createFromBuffer(await drawnWithin(contents));
  if (drawn.isEmpty()) throw new Error(WINDOW_PICTURE_WORDS.blank);
  return encoded(fitted(drawn));
}

/**
 * The window's next frame, or a refusal once `DRAW_WAIT_MS` passes. A
 * screenshot command that never answers would otherwise keep the page's one
 * debugger attached, and every later picture of that window would wait
 * behind it; letting the debugger go frees it for the next.
 */
async function drawnWithin(contents: WebContents): Promise<Buffer> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, refuse) => {
    timer = setTimeout(() => {
      if (!contents.isDestroyed() && contents.debugger.isAttached()) contents.debugger.detach();
      refuse(new Error(WINDOW_PICTURE_WORDS.slow));
    }, DRAW_WAIT_MS);
  });
  try {
    // The panel's longer deadline never ends first, so the refusal names a window, not a panel.
    return await Promise.race([drawnPicture(contents, new CaptureDeadline()), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Scaled down, never up, so its longer side is at most `SCREEN_PICTURE_LONGEST`. */
function fitted(image: NativeImage): NativeImage {
  const { width, height } = image.getSize();
  const longest = Math.max(width, height);
  if (longest <= SCREEN_PICTURE_LONGEST) return image;
  const scale = SCREEN_PICTURE_LONGEST / longest;
  return image.resize({
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    quality: "best",
  });
}

function encoded(image: NativeImage): ScreenPicture {
  const { width, height } = image.getSize();
  const png = image.toPNG();
  if (png.length <= TURN_IMAGE_MAX_BYTES)
    return { mimeType: "image/png", data: png.toString("base64"), width, height };
  const jpeg = image.toJPEG(JPEG_QUALITY);
  return { mimeType: "image/jpeg", data: jpeg.toString("base64"), width, height };
}
