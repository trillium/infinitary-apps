import { afterEach, describe, expect, test } from "vitest";
import { commands, page } from "vitest/browser";
import colors from "../../src/renderer/src/design/tokens/colors.css?raw";
import type { CardExportSeed, SeedPicture } from "../helpers/browserProvided";

/**
 * An exported card's page (docs/card-export.md) is one file read on a
 * desktop display set to light or dark. The ask: the page draws at 1436 px
 * wide in both schemes with the app's typefaces, the card's body in its frame,
 * its picture, and its buttons as labels with the default marked, and it
 * fetches nothing. The page is the host's own export of a stored card
 * (`commands.cardExportPage`).
 */

const DESKTOP = { width: 1436, height: 755 };

const PICTURE: SeedPicture = {
  path: "shots/layout.png",
  alt: "The stacked layout",
  width: 1180,
  height: 700,
};

const CARD: CardExportSeed = {
  title: "Pick the booking form layout",
  body: `<p>Two layouts for the booking form.</p><figure><img src="${PICTURE.path}" alt="${PICTURE.alt}"></figure>`,
  pictures: [PICTURE],
  closed: false,
  buttons: ["Stacked form", "Side by side"],
};

/** The first `--bg-0` of the tokens is the dark theme's, the second the light theme's. */
const [DARK_BACKGROUND, LIGHT_BACKGROUND] = [...colors.matchAll(/--bg-0:\s*(#[0-9a-f]{6})/gi)].map(
  (found) => found[1] as string,
);

const asRgb = (hex: string) => {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${value >> 16}, ${(value >> 8) & 255}, ${value & 255})`;
};

let opened: HTMLIFrameElement | undefined;
afterEach(() => opened?.remove());

/** The page, drawn in a frame of the test's page as a browser draws the file. */
async function openPage(card: CardExportSeed, scheme: "light" | "dark"): Promise<Document> {
  const html = await commands.cardExportPage(card, scheme);
  await page.viewport(DESKTOP.width, DESKTOP.height);
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
  const loaded = new Promise((done) => frame.addEventListener("load", done, { once: true }));
  frame.srcdoc = html;
  document.body.append(frame);
  opened = frame;
  await loaded;
  return frame.contentDocument as Document;
}

describe.each([
  ["dark", DARK_BACKGROUND],
  ["light", LIGHT_BACKGROUND],
] as const)("an exported card on a %s display", (scheme, background) => {
  test("draws whole at 1436 px with the display's colors, the app's typefaces and its default marked", async () => {
    const pageDocument = await openPage(CARD, scheme);
    const drawn = pageDocument.defaultView as Window;

    expect(drawn.innerWidth).toBe(DESKTOP.width);
    expect(drawn.getComputedStyle(pageDocument.body).backgroundColor).toBe(
      asRgb(background as string),
    );
    expect(pageDocument.documentElement.scrollWidth).toBeLessThanOrEqual(DESKTOP.width);

    // The app's typefaces come from the page's own data: faces, so the check is that they loaded.
    await pageDocument.fonts.ready;
    expect(pageDocument.fonts.check('16px "Space Grotesk"')).toBe(true);
    expect([...pageDocument.fonts].some((face) => face.status === "loaded")).toBe(true);

    const frame = pageDocument.querySelector<HTMLIFrameElement>("iframe.card-body");
    const body = frame?.contentDocument;
    if (!frame || !body) throw new Error("The page drew no frame for the card's body");
    // The frame follows the same scheme as the page around it.
    const token = (view: Window | null | undefined, root: HTMLElement) =>
      view?.getComputedStyle(root).getPropertyValue("--bg-0").trim().toLowerCase();
    expect(token(frame.contentWindow, body.documentElement)).toBe(
      (background as string).toLowerCase(),
    );
    expect(token(drawn, pageDocument.documentElement)).toBe((background as string).toLowerCase());
    await expect.poll(() => frame.clientHeight >= body.documentElement.scrollHeight).toBe(true);
    const picture = body.querySelector("img") as HTMLImageElement;
    await picture.decode();
    expect([picture.naturalWidth, picture.naturalHeight]).toEqual([PICTURE.width, PICTURE.height]);
    expect(picture.src.startsWith("data:")).toBe(true);

    const buttons = [...pageDocument.querySelectorAll<HTMLElement>(".choices li")];
    expect(buttons.map((button) => button.firstChild?.textContent?.trim())).toEqual(CARD.buttons);
    expect(buttons.map((button) => button.hasAttribute("data-default"))).toEqual([false, true]);
    // The marked one differs from the plain ones in its border.
    const border = (button: HTMLElement) => drawn.getComputedStyle(button).borderTopColor;
    expect(border(buttons[1] as HTMLElement)).not.toBe(border(buttons[0] as HTMLElement));
  });

  test("loads nothing past the file itself, in the page or in the card's frame", async () => {
    // The body asks for a remote picture. The policies of the page and of its frame must refuse a
    // remote picture and a remote typeface, which a violation report shows: a request that fails
    // on its own (an unreachable host) reports nothing.
    const remote = "https://remote.invalid/picture.png";
    const pageDocument = await openPage(
      { ...CARD, closed: true, body: `${CARD.body}<p><img src="${remote}" alt="Remote"></p>` },
      scheme,
    );
    const frame = pageDocument.querySelector<HTMLIFrameElement>("iframe.card-body");
    const body = frame?.contentDocument;
    if (!frame || !body) throw new Error("The page drew no frame for the card's body");

    const blocked = (document: Document, directive: string, make: () => Element) =>
      new Promise<string>((done) => {
        document.addEventListener(
          "securitypolicyviolation",
          (event) => done(event.violatedDirective),
          {
            once: true,
          },
        );
        document.head.append(make());
        setTimeout(() => done(`nothing blocked ${directive}`), 3000);
      });
    const picture = (view: Document) => () => {
      const image = view.createElement("img");
      image.src = "https://remote.invalid/later.png";
      return image;
    };
    const face = (view: Document) => () => {
      const style = view.createElement("style");
      style.textContent =
        "@font-face{font-family:Late;src:url(https://remote.invalid/late.woff2)}body{font-family:Late}";
      return style;
    };
    expect(await blocked(body, "img-src", picture(body))).toMatch(/^img-src|^default-src/);
    expect(await blocked(pageDocument, "img-src", picture(pageDocument))).toMatch(
      /^img-src|^default-src/,
    );
    expect(await blocked(body, "font-src", face(body))).toMatch(/^font-src|^default-src/);
  });
});

test("the two schemes draw different backgrounds", () => {
  expect(DARK_BACKGROUND).not.toBe(LIGHT_BACKGROUND);
});
