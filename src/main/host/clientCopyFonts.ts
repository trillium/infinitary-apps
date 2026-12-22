import fontsCss from "../../renderer/src/design/tokens/fonts.css?raw";
import { frameFontFiles } from "../frames/fontFiles";
import { fontFacesAsData } from "./fontFacesAsData";

let kept: string | undefined;

/**
 * The design system's faces as data, read once: the files do not change while
 * the app runs. A leaf, since `frameFontFiles` needs the build's asset plugin.
 */
export function clientCopyFonts(): string {
  kept ??= fontFacesAsData(fontsCss, frameFontFiles);
  return kept;
}
