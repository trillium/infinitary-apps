import { expect, test } from "vitest";
import { commands, page } from "vitest/browser";
import type { SeedPicture } from "../helpers/browserProvided";

/**
 * A client copy page (docs/client-copy.md) has no picture viewer: in the app
 * a click opens a picture whole, while on the page nothing in a card's frame
 * runs. The ask: a reader of an exported page sees every picture a card
 * shows at full size, the second and later pictures of a group included,
 * without the page fetching anything or running a card's script. The same ask
 * names the proof-log lines, which stayed buttons that do nothing.
 *
 * The page is the host's own export of cards whose pictures the core verified
 * (`commands.clientCopyPage`), drawn at a phone's width, where client copies
 * are read.
 */

const PHONE = { width: 390, height: 844 };

/**
 * A phone screenshot leads, taller than the 360 px the app stops a picture at,
 * then a desktop one, a crop narrower than a card, and five more, the last two
 * past the sixth picture the app draws in a group.
 */
const GROUP: SeedPicture[] = [
  { path: "shots/phone.png", alt: "The booking form on a phone", width: 1170, height: 2532 },
  { path: "shots/desk.png", alt: "The booking form on a desktop", width: 1178, height: 736 },
  { path: "shots/chip.png", alt: "The date chip, cropped close", width: 240, height: 160 },
  ...[1, 2, 3, 4, 5].map((step) => ({
    path: `shots/step-${step}.png`,
    alt: `Booking step ${step}`,
    width: 1280,
    height: 800,
  })),
];
const FOLDED: SeedPicture = {
  path: "shots/after.png",
  alt: "The notice after the change",
  width: 1360,
  height: 760,
};
const LOG_WORDS = "Unit test transcript";

const img = (picture: SeedPicture) => `<img src="${picture.path}" alt="${picture.alt}">`;

/** The page, drawn in a frame of the test's page as a browser draws the file. */
async function openPage(): Promise<Document> {
  const html = await commands.clientCopyPage([
    {
      title: "Pick the booking form layout",
      // A group marked new, as a change's After shows a view that had no Before.
      body: `<p>Eight screens of the new form.</p><figure class="inf-pictures" data-inf-new>${GROUP.map(img).join("")}<figcaption>Every screen</figcaption></figure>`,
      pictures: GROUP,
    },
    {
      title: "Ready to merge",
      // A proof log's line as the live validation table writes it; the export empties its address.
      body: `<h3>After</h3><details><summary>The notice after the change</summary><figure>${img(FOLDED)}</figure></details><p><button type="button" data-inf-log="app-frame://logs/t1-${"c".repeat(64)}.txt" data-inf-log-bytes="12288">${LOG_WORDS}</button> <span>12 KB</span></p>`,
      pictures: [FOLDED],
    },
  ]);
  await page.viewport(PHONE.width, PHONE.height);
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
  const loaded = new Promise((done) => frame.addEventListener("load", done, { once: true }));
  frame.srcdoc = html;
  document.body.append(frame);
  await loaded;
  return frame.contentDocument as Document;
}

/** A card's frame on the page, by its card's title, and the body drawn in it. */
function card(pageDocument: Document, title: string) {
  const frame = pageDocument.querySelector<HTMLIFrameElement>(`iframe[title="${title}"]`);
  if (!frame?.contentDocument) throw new Error(`The page drew no card called ${title}`);
  return { frame, body: frame.contentDocument };
}

/** Whether the card's frame is tall enough that nothing in its body sits below it. */
const holdsItsBody = ({ frame, body }: ReturnType<typeof card>) =>
  frame.clientHeight >= body.documentElement.scrollHeight;

test("every picture a card shows draws whole at the card's width on an exported page", async () => {
  const pageDocument = await openPage();

  const group = card(pageDocument, "Pick the booking form layout");
  await expect.poll(() => holdsItsBody(group)).toBe(true);
  const figure = group.body.querySelector("figure.inf-pictures") as HTMLElement;
  const room = figure.getBoundingClientRect().width;
  const pictures = [...figure.querySelectorAll("img")];
  await Promise.all(pictures.map((picture) => picture.decode()));
  // Each picture whole, at the card's width or its own when narrower, in the order written.
  let below = 0;
  for (const [index, picture] of pictures.entries()) {
    const wrote = GROUP[index] as SeedPicture;
    const box = picture.getBoundingClientRect();
    const width = Math.min(wrote.width, room);
    expect(picture.alt).toBe(wrote.alt);
    expect([picture.naturalWidth, picture.naturalHeight]).toEqual([wrote.width, wrote.height]);
    expect(box.width, wrote.alt).toBeCloseTo(width, 0);
    expect(box.height, wrote.alt).toBeCloseTo((width * wrote.height) / wrote.width, 0);
    expect(box.top, wrote.alt).toBeGreaterThanOrEqual(below);
    below = box.bottom;
  }
  // Nothing hides the seventh and eighth behind a "+2" tile, and the caption follows them.
  const drawn = group.body.defaultView as Window;
  expect(drawn.getComputedStyle(figure, "::after").content).toBe("none");
  // The group keeps its New tag, so it never reads as a view missing its Before.
  expect(drawn.getComputedStyle(figure, "::before").content).toBe('"New"');
  const caption = figure.querySelector("figcaption") as HTMLElement;
  expect(caption.getBoundingClientRect().top).toBeGreaterThanOrEqual(below);

  // A picture in a fold shows whole once the fold opens, and the card shrinks back once it closes.
  const merge = card(pageDocument, "Ready to merge");
  await expect.poll(() => holdsItsBody(merge)).toBe(true);
  const closed = merge.frame.clientHeight;
  const fold = merge.body.querySelector("details") as HTMLDetailsElement;
  fold.open = true;
  const folded = fold.querySelector("img") as HTMLImageElement;
  await folded.decode();
  await expect.poll(() => merge.frame.clientHeight).toBeGreaterThan(closed);
  await expect.poll(() => holdsItsBody(merge)).toBe(true);
  const width = Math.min(
    FOLDED.width,
    (folded.parentElement as HTMLElement).getBoundingClientRect().width,
  );
  expect(folded.getBoundingClientRect().width).toBeCloseTo(width, 0);
  expect(folded.getBoundingClientRect().height).toBeCloseTo(
    (width * FOLDED.height) / FOLDED.width,
    0,
  );
  fold.open = false;
  await expect.poll(() => merge.frame.clientHeight).toBe(closed);

  // The proof log's text is not on the page: its line keeps its words and takes no focus.
  const line = merge.body.querySelector("[data-inf-log]") as HTMLButtonElement;
  expect(line.textContent).toBe(LOG_WORDS);
  line.focus();
  expect(merge.body.activeElement).not.toBe(line);
});
