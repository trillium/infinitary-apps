import { basename } from "node:path";
import { APP_IDENTITIES, OWN_IDENTITY } from "@shared/codeNames";

/**
 * The words that have the Mac's tar name a bundle `Infinitary.app` when its
 * own folder is called something else, as the switch by folder keeps each
 * build in `Infinitary-<version>.app` (docs/rebuild.md, "What the other Macs
 * are sent"); none when the folder already carries an app's own name.
 *
 * Whoever gets the copy reads the name: an update keeps only the app it kept
 * before, and a join or an update over SSH starts the program the folder is
 * named after.
 *
 * tar's `-s` also rewrites what a link points at unless `S` says not to, and
 * a framework's links (`Current -> A`) would all match this pattern.
 */
export function sentUnderAppName(bundle: string): string[] {
  const names = Object.values(APP_IDENTITIES).flatMap(({ app }) => Object.values(app));
  if (names.includes(basename(bundle, ".app"))) return [];
  return ["-s", `|^[^/]*|${APP_IDENTITIES[OWN_IDENTITY].app.release}.app|S`];
}
