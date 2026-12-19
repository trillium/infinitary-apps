import { deviceNamed } from "@shared/devices";
import { type CardViewAsk, viewsAs } from "@shared/screens";
import { z } from "zod";
import type { ScreenPictureTaken } from "../devices/screenPictures";
import type { Screens, ScreenView } from "../devices/screens";

/**
 * The `screens` tool's own arguments, words and answer, and `show_card`'s
 * words and wait (docs/screens.md, "What a program does with them"). Every argument
 * `screens` takes is optional: with none, the answer lists every screen and
 * adds nothing, so a program that sends no arguments reads the same answer it
 * always did (FORK-862).
 */

export const screensArguments = {
  machine: z
    .string()
    .min(1)
    .max(80)
    .optional()
    .describe("Only the screens on this computer or phone, by either of its names"),
  include: z
    .strictObject({
      card: z
        .boolean()
        .optional()
        .describe("Each front card's whole contents, as card reads them with full"),
      screenshot: z
        .boolean()
        .optional()
        .describe("Each screen's picture as it is drawn now, as screenshot takes one"),
    })
    .optional()
    .describe("What to add to each screen"),
};

export type ScreensAsked = { machine?: string; include?: { card?: boolean; screenshot?: boolean } };

// i18n-exempt: read by the connected program, never shown to a person
export const SCREENS_DESCRIPTION = [
  "Each window and phone that shows the cards: the card it shows in front, whether the screen is on view, and the computer or phone it is on.",
  "view is how it shows that card: maximized or not; scroll, from 0 at the card's top to 1 at its end, or null when the card fits whole; and open, the picture, diagram, recording, log, part or file opened over the whole screen, with a picture's number among the pictures and diagrams in the card's body. A screen whose Infinitary is older gives no view.",
  "Every argument is optional; with none it lists every screen.",
  'machine keeps the screens on one computer or phone, by the name on shows or its own name, in any case: {"machine": "macbook"}.',
  'include adds to each screen: {"include": {"card": true}} gives each front card\'s whole contents (words, buttons, questions, version, pictures and files), as card reads them with full, for a program allowed to read cards.',
  '{"include": {"screenshot": true}} gives each screen\'s picture as it is drawn now, as screenshot takes one, for a program allowed to read cards: the pictures follow the list as images, and each screen\'s picture names its image by number, counted from 1, with its type, size and when it was taken, or says why that screen has none, such as a phone.',
  'Together, {"machine": "macbook", "include": {"card": true, "screenshot": true}} reads what one computer shows, and a picture of it, in one call.',
  'To wait for the next change on any screen, name the revision it answered as after, with wait_seconds up to 50: {"after": 12, "wait_seconds": 30}.',
].join(" ");

/** The screens on the computer or phone `machine` names, by either of its names; every one when it names none. */
export function onMachine(every: ScreenView[], machine: string | undefined): ScreenView[] {
  if (machine === undefined) return every;
  return every.filter((one) => deviceNamed({ name: one.on, ownName: one.ownName }, machine));
}

/** What screens says when no screen is up on the machine a program named. */
export function noScreenOn(machine: string, every: readonly { on: string }[]): string {
  const where = [...new Set(every.map((one) => one.on))];
  // i18n-exempt: read by the connected program, never shown to a person
  return where.length === 0
    ? `No screen is up on ${machine}, and none is up anywhere now.`
    : `No screen is up on ${machine}; screens are up on ${where.join(", ")}.`;
}

/** A screen's picture as its row names it: its place among the answer's images, or why it has none. */
export type ScreenPictureRow =
  | { image: number; mime_type: string; width: number; height: number; taken_at: string }
  | { not_taken: string };

/**
 * Each screen's picture for `include` `screenshot`, all asked at once, so
 * one window that does not answer holds the call no longer than its own
 * wait. `rows` follows `shown`, and `images` holds the pictures in that
 * order, each row's `image` its place among them counted from 1. A screen
 * that cannot take one, such as a phone, says why in its own row instead
 * of refusing the call, so every other screen's picture still answers.
 */
export async function picturesOf(
  shown: readonly ScreenView[],
  picture: (screen: string) => Promise<ScreenPictureTaken>,
  now: () => number,
): Promise<{ rows: ScreenPictureRow[]; images: { mimeType: string; data: string }[] }> {
  const taken = await Promise.all(
    shown.map((one) =>
      picture(one.screen).then(
        ({ picture: drawn }) => ({ drawn, at: now() }),
        (error: unknown) => ({ why: error instanceof Error ? error.message : String(error) }),
      ),
    ),
  );
  const images: { mimeType: string; data: string }[] = [];
  const rows = taken.map((one): ScreenPictureRow => {
    if ("why" in one) return { not_taken: one.why };
    images.push({ mimeType: one.drawn.mimeType, data: one.drawn.data });
    return {
      image: images.length,
      mime_type: one.drawn.mimeType,
      width: one.drawn.width,
      height: one.drawn.height,
      taken_at: new Date(one.at).toISOString(),
    };
  });
  return { rows, images };
}

/** What `screens` reaches of the connector for one caller. */
export type ScreensReach<C extends { id: string }> = {
  screens: Pick<Screens, "list" | "revision">;
  /** The open cards the caller reads; undefined for one not allowed to read cards, which gets each front card's id alone. */
  cards: (() => Promise<C[]>) | undefined;
  /** A front card as its screen's row carries it. */
  cardRow: (card: C) => unknown;
  picture: ((screen: string) => Promise<ScreenPictureTaken>) | undefined;
  now: () => number;
};

/**
 * `screens`' answer: every screen, or those on the machine named, each with
 * its front card, and with `pictured` each screen's picture as `images`,
 * which the connector serves beside the list.
 */
export async function screensAnswer<C extends { id: string }>(
  asked: { machine?: string; pictured?: boolean },
  reach: ScreensReach<C>,
): Promise<{ answer: Record<string, unknown>; images?: { mimeType: string; data: string }[] }> {
  const cards = reach.cards ? await reach.cards() : [];
  const every = reach.screens.list();
  // Read with the list, so a screen that changes while the pictures are taken shows after this revision.
  const revision = reach.screens.revision();
  const shown = onMachine(every, asked.machine);
  const notes = [
    ...(reach.cards
      ? []
      : [
          // i18n-exempt: read by the connected program, never shown to a person
          "Each card is named by its id alone; a service allowed to read cards also gets its title, buttons and questions.",
        ]),
    ...(asked.machine !== undefined && shown.length === 0
      ? [noScreenOn(asked.machine, every)]
      : []),
  ];
  const pictures =
    asked.pictured && reach.picture ? await picturesOf(shown, reach.picture, reach.now) : undefined;
  const answer = {
    revision,
    screens: shown.map((one, at) => {
      const card = one.card ? cards.find((open) => open.id === one.card) : undefined;
      return {
        screen: one.screen,
        on: one.on,
        kind: one.kind,
        visible: one.visible,
        since: new Date(one.since).toISOString(),
        card: card ? reach.cardRow(card) : one.card,
        ...(one.view === undefined ? {} : { view: one.view }),
        ...(pictures ? { picture: pictures.rows[at] } : {}),
      };
    }),
    ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
  };
  return pictures ? { answer, images: pictures.images } : { answer };
}

export const SHOW_CARD_DESCRIPTION =
  // i18n-exempt: read by the connected program, never shown to a person
  "Brings an open card to the front of one screen that screens lists, and answers once that screen says it shows it. It also sets how the screen shows the card: maximized true or false, scroll from 0 at the card's top to 1 at its end, and picture, the number of a picture or diagram to open over the whole screen, counted in the order the card draws them, or null to close what is open. What you leave out stays as it is; the answer's view is what the screen says after.";

/** How long show_card waits for the screen to say it shows the card, in milliseconds. */
const SHOWN_WAIT_MS = 5_000;

/**
 * Brings `card` to the front of the screen that is up as `screen`, viewed as
 * `ask` asks, and answers once that screen says so or the wait is over.
 */
export async function showOn(
  screens: Pick<Screens, "list" | "front" | "revision" | "changedAfter">,
  screen: string,
  card: string,
  ask: CardViewAsk | undefined,
): Promise<Record<string, unknown>> {
  const target = () => screens.list().find((one) => one.screen === screen);
  const asAsked = () => {
    const now = target();
    return now?.card === card && (!ask || (!!now.view && viewsAs(now.view, ask)));
  };
  const answer = (shown: "already" | "yes" | "not yet") => {
    const seen = target()?.view;
    return { screen, card, shown, ...(ask && seen !== undefined ? { view: seen } : {}) };
  };
  if (asAsked()) return answer("already");
  screens.front(screen, card, ask);
  // A real clock, not the service's own (`ConnectorHost.now`): the wait is for the screen.
  const until = Date.now() + SHOWN_WAIT_MS;
  while (!asAsked() && Date.now() < until)
    await screens.changedAfter(screens.revision(), until - Date.now());
  if (asAsked()) return answer("yes");
  // i18n-exempt: read by the connected program, never shown to a person
  const note =
    target()?.card === card
      ? "The screen shows the card but has not said it views it as asked; view is how it views it now. A picture number the card does not have opens nothing."
      : "The screen was asked but has not said it shows the card; screens says what it shows now.";
  // i18n-exempt: an answer's closed word, read by the connected program
  return { ...answer("not yet"), note };
}
