import { readFileSync } from "node:fs";

const FONT_URL = /url\(\s*['"]?\.\.\/assets\/fonts\/([A-Za-z0-9._-]+)['"]?\s*\)/g;

/**
 * The design system's font faces with each file inlined as a `data:` address,
 * for a page that loads nothing (docs/card-export.md). A face whose file is
 * missing keeps no source rather than naming an address the page cannot reach.
 */
export function fontFacesAsData(
  css: string,
  files: Readonly<Record<string, string>>,
  read: (path: string) => Buffer = readFileSync,
): string {
  return css.replaceAll(FONT_URL, (_match, file: string) => {
    const path = Object.hasOwn(files, file) ? files[file] : undefined;
    if (!path) return "local(none)";
    return `url(data:font/woff2;base64,${read(path).toString("base64")})`;
  });
}
