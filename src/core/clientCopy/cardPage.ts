import { createHash } from "node:crypto";
import type { Card, CardAuthor } from "@shared/cards";
import { currentLanguage } from "@shared/i18n/current";
import { textDirection } from "@shared/i18n/languages";
import * as m from "@shared/i18n/messages.generated";
import { z } from "zod";
import { inlinePictures } from "./projection";
import { escapeAttribute, escapeText, frameDocument, SIZE_SCRIPT } from "./render";

/**
 * One card as a self-contained page (docs/card-export.md): its title and
 * sender, its body drawn by the client copy's renderer in a frame that runs
 * nothing, its buttons as labels with the default marked, and a line that
 * says to answer in the app. The projection is one strict schema, so the
 * thread, the captain's answers, a model, a place and a path have no field to
 * ride in; the builder writes each field from a typed source.
 */

export const exportedCardSchema = z.strictObject({
  title: z.string(),
  sender: z.enum(["firstmate", "crewmate", "host"]),
  body: z.string(),
  actions: z.array(z.strictObject({ label: z.string(), default: z.boolean() })),
});
export type ExportedCard = z.infer<typeof exportedCardSchema>;

/** What the builder reads of a card, open or closed: the fields every shape of a card shares. */
export type CardToExport = Pick<Card, "title" | "body" | "author"> & {
  taskId?: string | undefined;
  actions: readonly { label: string; default?: boolean | undefined }[];
};

export function buildExportedCard(
  card: CardToExport,
  picture: Parameters<typeof inlinePictures>[2],
): ExportedCard {
  return exportedCardSchema.parse({
    title: card.title,
    sender: card.author,
    body: inlinePictures(card.body, card.taskId ?? "", picture),
    actions: card.actions.map((action) => ({
      label: action.label,
      default: action.default === true,
    })),
  });
}

const SENDER_WORDS: Record<CardAuthor, () => string> = {
  firstmate: m.cardExportFromFirstmate,
  crewmate: m.cardExportFromCrewmate,
  host: m.cardExportFromHost,
};

/**
 * Each rule of the light theme, and the picture rules keyed on it, rewritten
 * to follow the display's scheme: the page has no script to set a theme
 * attribute, so the light tokens apply under `prefers-color-scheme: light`
 * and the dark ones stay the default.
 */
export function followDisplayScheme(css: string): string {
  const lightRules: string[] = [];
  const rest = css.replace(
    /(?<=^|\})(\s*)([^{}]*\[data-theme="light"\][^{}]*)\{([^{}]*)\}/g,
    (whole, space: string, selector: string, declarations: string) => {
      if (selector.replace(/\/\*[\s\S]*?\*\//g, "").trim() !== '[data-theme="light"]') return whole;
      lightRules.push(`:root{${declarations}}`);
      return space;
    },
  );
  const pictures = rest.replace(
    /:root:not\(\[data-theme="light"\]\) \[data-inf-theme="light"\],\s*:root\[data-theme="light"\] \[data-inf-theme="dark"\]\s*\{\s*display:\s*none;\s*\}/,
    '@media (prefers-color-scheme: dark){[data-inf-theme="light"]{display:none}}' +
      '@media (prefers-color-scheme: light){[data-inf-theme="dark"]{display:none}}',
  );
  return `${pictures}\n@media (prefers-color-scheme: light){${lightRules.join("")}}`;
}

/**
 * The page. `style` is the app's own look and `fonts` its typefaces as
 * `data:` faces, both handed over by the host (the core imports no renderer
 * file). The page loads nothing: its policy names `data:` pictures and
 * typefaces, inline styles and the one script the client copy's page runs,
 * pinned by its hash, which sizes the card's frame to its body.
 */
export function renderCardPage(
  card: ExportedCard,
  options: { style: string; fonts: string },
): string {
  const language = currentLanguage();
  const style = `${options.fonts}\n${followDisplayScheme(options.style)}`;
  const scriptHash = createHash("sha256").update(SIZE_SCRIPT).digest("base64");
  const policy =
    `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-src about:; ` +
    // i18n-exempt: a policy, not words
    `script-src 'sha256-${scriptHash}'`;
  // i18n-exempt: a stylesheet, not words
  const pageStyle = `${style}
body{margin:0;padding:2rem 1rem;background:var(--bg-0);color:var(--fg-1)}
main{max-width:64rem;margin:0 auto}
h1{font-size:var(--text-lg)}
.sender,.answer{color:var(--fg-3)}
iframe.card-body{width:100%;min-height:6rem;border:0;display:block}
.choices{list-style:none;margin:1rem 0;padding:0;display:flex;flex-wrap:wrap;gap:var(--space-2)}
.choices li{padding:var(--space-1) var(--space-3);border:1px solid var(--line-2);border-radius:var(--radius-m);background:var(--bg-2);color:var(--fg-1)}
.choices li[data-default]{border-color:var(--accent);background:var(--accent-dim)}
.choices .tag{margin-inline-start:var(--space-2);font-size:var(--text-xs);color:var(--accent)}`;
  const choices = card.actions.length
    ? `<ul class="choices">${card.actions
        .map(
          (action) =>
            `<li${action.default ? " data-default" : ""}>${escapeText(action.label)}${
              action.default ? ` <span class="tag">${escapeText(m.cardExportDefault())}</span>` : ""
            }</li>`,
        )
        .join("")}</ul><p class="answer">${escapeText(m.cardExportAnswerInApp())}</p>`
    : "";
  return (
    `<!doctype html><html lang="${escapeAttribute(language)}" dir="${textDirection(language)}"><head>` +
    `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<meta name="color-scheme" content="dark light">` +
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    `<title>${escapeText(card.title)}</title><style>${pageStyle}</style></head>` +
    `<body><main><h1>${escapeText(card.title)}</h1>` +
    `<p class="sender">${escapeText(SENDER_WORDS[card.sender]())}</p>` +
    `<iframe class="card-body" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" ` +
    // i18n-exempt: markup, not words
    `title="${escapeAttribute(card.title)}" srcdoc="${escapeAttribute(frameDocument(card.body, style, language, true))}"></iframe>` +
    `${choices}</main><script>${SIZE_SCRIPT}</script></body></html>\n`
  );
}
