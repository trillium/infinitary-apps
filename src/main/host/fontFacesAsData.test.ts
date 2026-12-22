import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fontFacesAsData } from "./fontFacesAsData";

/**
 * The card export page loads nothing (docs/card-export.md), so every face of
 * the design system's own stylesheet must come out as a `data:` address.
 */
const FONT_DIR = join(process.cwd(), "src/renderer/src/design/assets/fonts");
const css = readFileSync(join(process.cwd(), "src/renderer/src/design/tokens/fonts.css"), "utf8");
const files = Object.fromEntries(readdirSync(FONT_DIR).map((name) => [name, join(FONT_DIR, name)]));

describe("the design system's faces as data", () => {
  it("leaves no address that names a file, and one data face for each face the stylesheet declares", () => {
    const inlined = fontFacesAsData(css, files);
    expect(inlined).not.toContain("../assets/fonts");
    expect(inlined).not.toContain("local(none)");
    const declared = css.match(/@font-face/g)?.length ?? 0;
    expect(declared).toBeGreaterThan(0);
    expect(inlined.match(/url\(data:font\/woff2;base64,[A-Za-z0-9+/=]+\)/g)?.length).toBe(declared);
  });

  it("keeps no source for a face whose file is missing, never an address the page cannot reach", () => {
    const inlined = fontFacesAsData(css, {});
    expect(inlined).not.toContain("url(");
    expect(inlined).toContain("local(none)");
  });
});
