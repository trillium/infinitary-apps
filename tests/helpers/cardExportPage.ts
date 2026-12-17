import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cardExport } from "../../src/core/clientCopy/cardExport";
import { appPathsFor } from "../../src/core/paths";
import { CardStore } from "../../src/core/storage/cardStore";
import { openInMemoryDatabase } from "../../src/core/storage/db";
import { clientCopyStyle } from "../../src/main/host/clientCopyStyle";
import { fontFacesAsData } from "../../src/main/host/fontFacesAsData";
import { bandedPng, storeCardWithPictures } from "./browserCardPictures";
import type { CardExportSeed } from "./browserProvided";

const FONT_DIR = join(process.cwd(), "src/renderer/src/design/assets/fonts");
const FONTS_CSS = join(process.cwd(), "src/renderer/src/design/tokens/fonts.css");

/**
 * One card's export page as the host makes it (docs/card-export.md): the card
 * stored in a real card store with its pictures verified by the core, then
 * drawn by the host's own export with the app's own look and the real font
 * files as `data:` faces. The build's asset plugin is the only thing left
 * out: it maps the same files by name.
 */
export async function cardExportPage(seed: CardExportSeed): Promise<string> {
  const home = mkdtempSync(join(tmpdir(), "infinitary-card-export-"));
  const db = openInMemoryDatabase();
  try {
    const files = Object.fromEntries(
      readdirSync(FONT_DIR).map((name) => [name, join(FONT_DIR, name)]),
    );
    const fonts = fontFacesAsData(readFileSync(FONTS_CSS, "utf8"), files);
    await storeCardWithPictures(
      db,
      home,
      {
        id: "c1",
        taskId: "t1",
        author: "crewmate",
        priority: 0,
        title: seed.title,
        meta: "",
        body: seed.body,
        actions: seed.buttons.map((label, index) => ({
          id: `a${index}`,
          label,
          ...(index === 1 ? { default: true } : {}),
        })),
        status: "ready",
        createdAt: 1,
      },
      seed.pictures.map((picture) => ({ path: picture.path, bytes: bandedPng(picture) })),
    );
    const store = new CardStore(db);
    if (seed.closed) store.resolve("c1", "a0");
    const page = cardExport({
      cards: store,
      paths: appPathsFor(home),
      style: clientCopyStyle,
      fonts: () => fonts,
    }).page({ cardId: "c1" });
    if (page.html === undefined) throw new Error(`The export refused the page: ${page.text}`);
    return page.html;
  } finally {
    db.close();
    rmSync(home, { recursive: true, force: true });
  }
}
