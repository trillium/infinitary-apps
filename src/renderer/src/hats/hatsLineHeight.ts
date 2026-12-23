import { HATS_LINE_HEIGHT_MARK, type HatsSettings, hatLineHeight } from "@shared/hats";

/** The line height hats.css spaces the lines to, a multiple of each line's font size. */
const LINE_HEIGHT_TOKEN = "--hats-leading";

/** The type tokens the window's words are set in (tokens/typography.css). */
const FACES = ["--font-ui", "--font-text", "--font-mono"] as const;

/**
 * The tallest text box of the window's faces, in ems. A hat sits on the top
 * edge of its word's text box, the font's ascent and descent, which is what a
 * range over the text measures, whatever the line height. The faces are the
 * person's choice (docs/fonts.md), so each is measured, never assumed.
 */
function textBoxShare(): number {
  let tallest = 0;
  for (const face of FACES) {
    const probe = document.createElement("span");
    probe.setAttribute("data-hats-mirror", "");
    probe.style.cssText = `position:fixed;left:0;top:0;visibility:hidden;white-space:pre;font-size:100px;font-family:var(${face})`;
    // i18n-exempt: a hidden probe measured and removed at once, never read
    probe.textContent = "Hg";
    document.body.append(probe);
    const range = document.createRange();
    range.selectNodeContents(probe);
    tallest = Math.max(tallest, range.getBoundingClientRect().height / 100);
    probe.remove();
  }
  return tallest;
}

export type LineSpacing = {
  /**
   * Measures the faces again and sets the line height they and the hat
   * settings need, before every scan; true when that moved the lines.
   */
  measure: (
    settings: Pick<HatsSettings, "sizeAdjustment" | "verticalOffset">,
    shaped: boolean,
  ) => boolean;
  /** The line height the last measure set, which a card's or a panel's page sets on its own lines (hatFrames.ts). */
  leading: () => number | null;
  /** Gives the window back its own line heights. */
  end: () => void;
};

/**
 * Line height for hats (docs/hats.md): while it runs, every line of the
 * window's own text is spaced so a hat fits between it and the line above.
 * The root's mark holds the line height itself, so one attribute says both
 * that the lines are spaced and how far: a text box that sizes itself in
 * pixels, as the message box does, watches that attribute alone.
 * A face that finishes loading changes the text boxes, so it asks for a scan,
 * which measures again before it reads the words.
 */
export function spaceLinesForHats(rescan: () => void): LineSpacing {
  const root = document.documentElement;
  let leading: number | null = null;
  document.fonts?.addEventListener("loadingdone", rescan);
  return {
    measure: (settings, shaped) => {
      leading = hatLineHeight(textBoxShare(), settings, shaped);
      const height = String(leading);
      if (root.getAttribute(HATS_LINE_HEIGHT_MARK) === height) return false;
      root.style.setProperty(LINE_HEIGHT_TOKEN, height);
      root.setAttribute(HATS_LINE_HEIGHT_MARK, height);
      return true;
    },
    leading: () => leading,
    end: () => {
      document.fonts?.removeEventListener("loadingdone", rescan);
      root.removeAttribute(HATS_LINE_HEIGHT_MARK);
      root.style.removeProperty(LINE_HEIGHT_TOKEN);
    },
  };
}
