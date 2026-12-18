import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildExportedCard,
  followDisplayScheme,
  renderCardPage,
} from "../../core/clientCopy/cardPage";
import { clientCopyStyle } from "./clientCopyStyle";

/**
 * The card export page has no script to set a theme attribute, so it follows
 * the display's scheme (docs/card-export.md); this reads the app's own look,
 * which the core's tests cannot import.
 */
/** The first `--bg-0` of the tokens is the dark theme's, the second the light theme's. */
const [DARK, LIGHT] = [
  ...readFileSync(
    join(process.cwd(), "src/renderer/src/design/tokens/colors.css"),
    "utf8",
  ).matchAll(/--bg-0:\s*(#[0-9a-f]{6})/gi),
].map((found) => found[1] as string);

const FONT = "@font-face{font-family:Test;src:url(data:font/woff2;base64,AAAA)}";

describe("following the display's scheme", () => {
  const style = clientCopyStyle();

  it("moves the light tokens under the display's light scheme and leaves dark the default", () => {
    const followed = followDisplayScheme(style);
    expect(style).toContain(`[data-theme="light"] {\n  --bg-0: ${LIGHT};`);
    // No rule of the light theme still waits for a theme attribute no script of the page sets.
    expect(followed).not.toMatch(/\[data-theme="light"\]\s*\{\s*--bg-0/);
    expect(followed).not.toContain(':root[data-theme="light"] [data-inf-theme');
    const light = /@media \(prefers-color-scheme: light\)\{([\s\S]*)\}$/.exec(followed)?.[1] ?? "";
    expect(light).toContain(`--bg-0: ${LIGHT}`);
    expect(light).toContain("color-scheme: light");
    expect(followed).toContain(`--bg-0: ${DARK}`);
    expect(followed).toContain(
      '@media (prefers-color-scheme: light){[data-inf-theme="dark"]{display:none}}',
    );
  });

  it("is drawn into both the page and its frame", () => {
    const html = renderCardPage(
      buildExportedCard(
        { title: "T", body: "<p>b</p>", author: "firstmate", actions: [] },
        () => undefined,
      ),
      { style, fonts: FONT },
    );
    expect(html.match(/prefers-color-scheme: light/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('<meta name="color-scheme" content="dark light">');
  });
});
