import { mkdirSync } from "node:fs";
import type { ExportCardInput, ExportedCardPage } from "@shared/cardExport";
import { CLIENT_COPY_AUTHORS } from "@shared/clientCopy";
import { CLIENT_COPY_PAGE_MAX_CHARS } from "@shared/work";
import type { AppPaths } from "../paths";
import type { CardStore } from "../storage/cardStore";
import { buildExportedCard, renderCardPage } from "./cardPage";
import { pictureReader, targetOf, writeClientCopyFile } from "./export";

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
  /** Whether the Settings switch lets agents export a card; on unless the person turned it off. */
  enabled?: () => boolean;
};

/**
 * The host's own card export (docs/card-export.md): one card, open or closed,
 * projected through the strict schema and drawn as one page.
 */
export function cardExport(deps: CardExportDeps): CardPageOfHome {
  return {
    page({ cardId }) {
      if (deps.enabled && !deps.enabled())
        return {
          // i18n-exempt: this tool's answers are read by an agent, in English
          text: "Card export is turned off in Settings, under Appearance. Ask the captain to turn it on.",
          refused: "refused",
        };
      // A closed card is drawn as the captain last saw it, as the client copy draws one.
      const card = deps.cards.past(cardId) ?? deps.cards.get(cardId);
      if (!card)
        // i18n-exempt: this tool's answers are read by an agent, in English
        return { text: `No card has the id ${cardId}.`, refused: "invalid" };
      // A card the host raised carries paths, accounts and call inputs the page may not hold.
      if (!isCrewAuthor(card.author))
        return {
          // i18n-exempt: this tool's answers are read by an agent, in English
          text: "Only a card the first mate or a crewmate wrote can be exported.",
          refused: "refused",
        };
      const html = renderCardPage(
        buildExportedCard({ ...card, author: card.author }, pictureReader(deps.paths)),
        { style: deps.style(), fonts: deps.fonts() },
      );
      if (html.length > CLIENT_COPY_PAGE_MAX_CHARS)
        return {
          // i18n-exempt: this tool's answers are read by an agent, in English
          text: "The page is too large to write; export a card with fewer pictures.",
          refused: "refused",
        };
      return { html };
    },
  };
}

const isCrewAuthor = (author: string): author is (typeof CLIENT_COPY_AUTHORS)[number] =>
  (CLIENT_COPY_AUTHORS as readonly string[]).includes(author);

/**
 * The tool's side of an export, run where the agent's folder is: the target
 * is checked before the home is asked, then the page is written through the
 * client copy's own write, which checks it again since the ask can be a long
 * wait for a remote home. `folder` is the bound: the folder the command's
 * shell is in, or the agent's working folder for the tool.
 */
export async function exportCardTo(
  ask: (input: ExportCardInput) => Promise<ExportedCardPage> | ExportedCardPage,
  input: ExportCardInput & { out: string },
  folder: string,
): Promise<string> {
  const before = targetOf(input.out, folder);
  if (typeof before !== "string") throw new Error(before.text ?? "Refused.");
  const made = await ask({ cardId: input.cardId });
  // i18n-exempt: this tool's answers are read by an agent, in English
  if (made.html === undefined) throw new Error(made.text ?? "Refused.");
  const target = writeClientCopyFile({ out: input.out, cwd: folder }, made.html);
  if (typeof target !== "string") throw new Error(target.text ?? "Refused.");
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
  /** The look on disk: the Settings switch for card export, on unless turned off. */
  settings: { getAppearance(): { cardExport?: boolean | undefined } };
  host: { clientCopyStyle?: () => string; clientCopyFonts?: () => string };
  supervisor: {
    hostOps: { setCardExport(wired: CardPageOfHome & { folder: string }): void };
  };
}): void {
  mkdirSync(options.paths.firstmateHomeDir, { recursive: true });
  options.supervisor.hostOps.setCardExport({
    ...cardExport({
      enabled: () => options.settings.getAppearance().cardExport !== false,
      cards: options.cardStore,
      paths: options.paths,
      style: () => options.host.clientCopyStyle?.() ?? "",
      fonts: () => options.host.clientCopyFonts?.() ?? "",
    }),
    folder: options.paths.firstmateHomeDir,
  });
}
