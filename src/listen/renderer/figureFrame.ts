import revealsCss from "../../renderer/src/design/reveals.css?raw";
import colorsCss from "../../renderer/src/design/tokens/colors.css?raw";
import effectsCss from "../../renderer/src/design/tokens/effects.css?raw";
import fontsCss from "../../renderer/src/design/tokens/fonts.css?raw";
import spacingCss from "../../renderer/src/design/tokens/spacing.css?raw";
import typographyCss from "../../renderer/src/design/tokens/typography.css?raw";
import { FRAME_BASE_STYLE } from "../../renderer/src/plugins/frames/frameStylesheet";
import { TRADEOFF_BARS_STYLE } from "../../renderer/src/plugins/frames/tradeoffBarsStyle";
import type { ListenTheme } from "../shared/view";

/**
 * The frame a card's figures are drawn in (docs/listen.md, "What the window
 * shows"): the same stylesheet a card's frame carries in Infinitary's
 * window, in a frame that runs no script, so a figure looks as it does on
 * the card and does nothing else. The typefaces are Listen's own copies.
 */

const FONT_FILES = import.meta.glob("../../renderer/src/design/assets/fonts/*.woff2", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

const FONT_URL = /url\(\s*['"]?\.\.\/assets\/fonts\/([A-Za-z0-9._-]+)['"]?\s*\)/g;

function fontFaces(): string {
  const byName = new Map(
    Object.entries(FONT_FILES).map(([path, url]) => [
      path.slice(path.lastIndexOf("/") + 1),
      new URL(url, document.baseURI).href,
    ]),
  );
  return fontsCss.replaceAll(FONT_URL, (whole, file: string) => {
    const url = byName.get(file);
    return url ? `url(${JSON.stringify(url)})` : whole;
  });
}

const FIGURE_STYLE = `
  body { padding: 0; display: flex; flex-direction: column; gap: var(--space-5); }
  figure { margin: 0; }
  figure svg, figure img { display: block; max-width: 100%; height: auto; margin: 0 auto; }
  figure img { max-height: 70vh; object-fit: contain; }
  figcaption { color: var(--fg-2); font-size: var(--text-sm); margin-top: var(--space-2); text-align: center; }
`;

let stylesheet: string | undefined;

function frameStyles(): string {
  stylesheet ??= [
    colorsCss,
    typographyCss,
    spacingCss,
    effectsCss,
    revealsCss,
    fontFaces(),
    FRAME_BASE_STYLE,
    TRADEOFF_BARS_STYLE,
    FIGURE_STYLE,
  ].join("\n");
  return stylesheet;
}

/** The whole document a frame draws `html` in; nothing in it loads from anywhere but Listen. */
export function figureDocument(
  html: string,
  language: string,
  direction: string,
  theme: ListenTheme,
): string {
  const policy =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'self' file:";
  return `<!doctype html><html lang="${language}" dir="${direction}" data-theme="${theme}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style>${frameStyles()}</style></head><body>${html}</body></html>`;
}

/**
 * Draws `html` in `frame` and keeps the frame as tall as what it draws. The
 * frame runs no script (`sandbox` without `allow-scripts`); it keeps the
 * page's origin only so the page can measure it. `data-frame-drawn` marks
 * it once its page has loaded, as the app's own frames are marked
 * (docs/e2e-contracts.md, "Frames are read through the door").
 */
export function drawFigures(
  frame: HTMLIFrameElement,
  html: string,
  language: string,
  direction: string,
  theme: ListenTheme,
): void {
  frame.setAttribute("sandbox", "allow-same-origin");
  delete frame.dataset.frameDrawn;
  frame.onload = () => {
    const body = frame.contentDocument?.body;
    if (!body) return;
    frame.dataset.frameDrawn = "";
    const fitHeight = () => {
      frame.style.height = `${Math.ceil(body.scrollHeight)}px`;
    };
    fitHeight();
    new ResizeObserver(fitHeight).observe(body);
  };
  frame.srcdoc = figureDocument(html, language, direction, theme);
}

/** Turns figures already drawn to the captain's new look, as a card's frame turns with the window. */
export function paintFigures(frame: HTMLIFrameElement, theme: ListenTheme): void {
  const root = frame.contentDocument?.documentElement;
  if (root) root.dataset.theme = theme;
}
