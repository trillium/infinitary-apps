import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  CARD_EXPORT_PAGE_MAX_CHARS,
  type ExportCardInput,
  type ExportedCardPage,
} from "@shared/cardExport";
import { type AppPaths, crewmateCardPicturesDir } from "../paths";
import type { CardStore } from "../storage/cardStore";
import { buildExportedCard, renderCardPage } from "./cardPage";
import { targetOf } from "./export";

/** The home's page for one card, asked each time by the tool, here or from a computer that runs work. */
export type CardPageOfHome = {
  page(input: ExportCardInput): ExportedCardPage;
};

export type CardExportDeps = {
  cards: Pick<CardStore, "get" | "past">;
  paths: AppPaths;
  /** The app's own look and typefaces as stylesheets; the renderer's files are the host's to read, not the core's. */
  style: () => string;
  fonts: () => string;
};

/**
 * The host's own card export (docs/card-export.md): one card, open or closed,
 * projected through the strict schema and drawn as one page.
 */
export function cardExport(deps: CardExportDeps): CardPageOfHome {
  return {
    page({ cardId }) {
      // A closed card is drawn as the captain last saw it, as the client copy draws one.
      const card = deps.cards.past(cardId) ?? deps.cards.get(cardId);
      if (!card)
        // i18n-exempt: this tool's answers are read by an agent, in English
        return { text: `No card has the id ${cardId}.`, refused: "invalid" };
      const html = renderCardPage(
        buildExportedCard(card, (taskId, fileName) => {
          try {
            return readFileSync(join(crewmateCardPicturesDir(deps.paths, taskId), fileName));
          } catch {
            return undefined;
          }
        }),
        { style: deps.style(), fonts: deps.fonts() },
      );
      if (html.length > CARD_EXPORT_PAGE_MAX_CHARS)
        return {
          // i18n-exempt: this tool's answers are read by an agent, in English
          text: "The page is too large to write; export a card with fewer pictures.",
          refused: "refused",
        };
      return { html };
    },
  };
}

/**
 * The tool's side of an export, run where the agent's folder is: the target
 * is checked before the home is asked, then the page is written inside that
 * folder, with the client copy's refusals. Answers the words the tool says.
 */
export async function exportCardTo(
  ask: (input: ExportCardInput) => Promise<ExportedCardPage> | ExportedCardPage,
  input: ExportCardInput & { out: string },
  cwd: string,
): Promise<string> {
  const target = targetOf(input.out, cwd);
  if (typeof target !== "string") throw new Error(target.text ?? "Refused.");
  const made = await ask({ cardId: input.cardId });
  // i18n-exempt: this tool's answers are read by an agent, in English
  if (made.html === undefined) throw new Error(made.text ?? "Refused.");
  writeFileSync(target, made.html);
  // i18n-exempt: this tool's answers are read by an agent, in English
  return `Wrote card ${input.cardId} as one page to ${target}.`;
}

/**
 * Serves `export_card` at the home: the first mate writes inside its own
 * folder, which is made now so the tool's write bound exists. The style and
 * faces are the host's, read on each export.
 */
export function startHomeCardExport(options: {
  cardStore: CardExportDeps["cards"];
  paths: AppPaths;
  host: { clientCopyStyle?: () => string; clientCopyFonts?: () => string };
  supervisor: {
    hostOps: { setCardExport(wired: CardPageOfHome & { folder: string }): void };
  };
}): void {
  mkdirSync(options.paths.firstmateHomeDir, { recursive: true });
  options.supervisor.hostOps.setCardExport({
    ...cardExport({
      cards: options.cardStore,
      paths: options.paths,
      style: () => options.host.clientCopyStyle?.() ?? "",
      fonts: () => options.host.clientCopyFonts?.() ?? "",
    }),
    folder: options.paths.firstmateHomeDir,
  });
}
