import { deviceNamed } from "@shared/devices";
import type { PlaceAnswer } from "@shared/fork_screenMoves";
import { z } from "zod";
import type { ScreenPictureTaken } from "../devices/screenPictures";
import type { Screens, ScreenView } from "../devices/screens";

/**
 * The `screens` tool's own arguments and words (docs/screens.md, "What a
 * program does with them"). Every argument is optional: with none, the
 * answer lists every screen and adds nothing, so a program that sends no
 * arguments reads the same answer it always did (FORK-862).
 */

export const screensArguments = {
  machine: z
    .string()
    .min(1)
    .max(80)
    .optional()
    .describe("Only the screens on this computer or phone, by either of its names"),
  screen: z.string().min(1).max(80).optional().describe("Only this screen, by the id a row names"),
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
      headings: z
        .boolean()
        .optional()
        .describe("Every heading of each front card or record, with its fraction and anchor"),
    })
    .optional()
    .describe("What to add to each screen"),
};

export type ScreensAsked = {
  machine?: string;
  screen?: string;
  include?: { card?: boolean; screenshot?: boolean; headings?: boolean };
};

// i18n-exempt: read by the connected program, never shown to a person
export const SCREENS_DESCRIPTION = [
  "Each window, phone and web view page that shows the cards: the card it shows in front (a page may show a task record instead), whether the screen is on view, the computer or phone it is on, and for a page kind browser with its reach, watch or full. A row's id goes to window_run and window_commands as their screen.",
  "Every argument is optional; with none it lists every screen.",
  'machine keeps the screens on one computer or phone, by the name on shows or its own name, in any case: {"machine": "macbook"}.',
  'include adds to each screen: {"include": {"card": true}} gives each front card\'s whole contents (words, buttons, questions, version, pictures and files), as card reads them with full, for a program allowed to read cards.',
  '{"include": {"screenshot": true}} gives each screen\'s picture as it is drawn now, as screenshot takes one, for a program allowed to read cards: the pictures follow the list as images, and each screen\'s picture names its image by number, counted from 1, with its type, size and when it was taken, or says why that screen has none, such as a phone.',
  'Together, {"machine": "macbook", "include": {"card": true, "screenshot": true}} reads what one computer shows, and a picture of it, in one call.',
  'Each row also names front (the card by id, with its title for a program allowed to read cards, or the task and its tab), pinned (who holds it in front) and place: top and bottom, the view\'s edges as fractions from 0 to 1 of what the card or record holds, at_end, and, for a program allowed to read cards, the heading in view. screen keeps one row by its id: {"screen": "page-ab12"}. {"include": {"headings": true}} lists every heading of each front card or record with its fraction and anchor, for a program allowed to read cards. show opens a card or a task\'s record on a screen, optionally pinned; scroll moves it to a point.',
  "view is how the screen shows its front card: maximized or not, and open, the picture, diagram, recording, log, part or file opened over the whole screen, with a picture's or diagram's number among those the card draws and how many there are (of), or null. show sets both. A screen whose Infinitary is older gives no view.",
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

/** A place without its heading's words, which are card words a service that may not read cards does not get. */
function withoutHeading(place: NonNullable<ScreenView["place"]>): ScreenView["place"] {
  const { heading: _words, ...rest } = place;
  return rest;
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
  /**
   * What the moves add to a row: absent while the person's switch is off (docs/screens.md,
   * "Moving what a screen shows"). `headings` asks the screen itself, live.
   */
  moves?: {
    keyOf: (taskId: string) => Promise<string>;
    headings: (screen: string) => Promise<NonNullable<PlaceAnswer["headings"]>>;
  };
};

/**
 * `screens`' answer: every screen, or those on the machine named, each with
 * its front card, and with `pictured` each screen's picture as `images`,
 * which the connector serves beside the list.
 */
export async function screensAnswer<C extends { id: string }>(
  asked: { machine?: string; screen?: string; pictured?: boolean; headings?: boolean },
  reach: ScreensReach<C>,
): Promise<{ answer: Record<string, unknown>; images?: { mimeType: string; data: string }[] }> {
  const cards = reach.cards ? await reach.cards() : [];
  const every = reach.screens.list();
  // Read with the list, so a screen that changes while the pictures are taken shows after this revision.
  const revision = reach.screens.revision();
  const named =
    asked.screen === undefined ? every : every.filter((one) => one.screen === asked.screen);
  const shown = onMachine(named, asked.machine);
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
    ...(asked.screen !== undefined && named.length === 0
      ? // i18n-exempt: read by the connected program, never shown to a person
        [`No screen ${asked.screen} is up; screens without screen lists the ones that are.`]
      : []),
  ];
  const moves = reach.moves;
  const headings =
    asked.headings && moves
      ? await Promise.all(
          shown.map((one) =>
            one.card || one.record
              ? moves.headings(one.screen).catch(() => undefined)
              : Promise.resolve(undefined),
          ),
        )
      : undefined;
  const tasks = moves
    ? new Map(
        await Promise.all(
          [...new Set(shown.flatMap((one) => (one.record ? [one.record.task] : [])))].map(
            async (id) => [id, await moves.keyOf(id).catch(() => id)] as const,
          ),
        ),
      )
    : new Map<string, string>();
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
        ...(one.reach ? { reach: one.reach } : {}),
        ...(one.record ? { record: one.record } : {}),
        ...(moves
          ? {
              front: one.card
                ? { card: one.card, ...(card ? { title: (card as { title?: string }).title } : {}) }
                : one.record
                  ? { task: tasks.get(one.record.task) ?? one.record.task, tab: one.record.tab }
                  : null,
              pinned: one.pinned?.by ?? null,
              ...(one.place ? { place: reach.cards ? one.place : withoutHeading(one.place) } : {}),
              ...(one.view !== undefined ? { view: one.view } : {}),
              ...(headings?.[at] ? { headings: headings[at] } : {}),
            }
          : {}),
        visible: one.visible,
        since: new Date(one.since).toISOString(),
        card: card ? reach.cardRow(card) : one.card,
        ...(pictures ? { picture: pictures.rows[at] } : {}),
      };
    }),
    ...(notes.length > 0 ? { note: notes.join(" ") } : {}),
  };
  return pictures ? { answer, images: pictures.images } : { answer };
}
