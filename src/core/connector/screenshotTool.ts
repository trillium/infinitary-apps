import type { TurnImage } from "@shared/cards";
import type { ConnectorAbility } from "@shared/connector";
import type { ScreenPictureTaken } from "../devices/screenPictures";
import type { ScreenView } from "../devices/screens";
import { onMachine } from "./screensTool";

/**
 * The connector's `screenshot` tool (docs/screens.md, "A picture of a
 * screen"): a picture of one screen as it is drawn at the call, and, with
 * words, the same picture sent to the first mate or a task's crewmate.
 * Its refusals are plain errors, which the connector answers as it answers
 * a `ToolRefused`.
 */

/**
 * A tool's answer with pictures: the connector serves `value` as its text,
 * as every answer, and each picture as an image beside it, which an MCP
 * program reads as a picture rather than as base64 words.
 */
export class PicturedAnswer {
  constructor(
    readonly value: unknown,
    readonly pictures: readonly { mimeType: string; data: string }[],
  ) {}
}

export type ScreenshotAsk = { screen: string; words?: string; to?: string; wait_seconds?: number };

/** What `screenshot` reaches of the connector for one caller. */
export type ScreenshotReach = {
  service: string;
  abilities: readonly ConnectorAbility[];
  /** The screens up now in `screens`' order; throws when this first mate keeps none. */
  screens: () => ScreenView[];
  picture: ((screen: string) => Promise<ScreenPictureTaken>) | undefined;
  /** A task by its key; throws, naming the key, when there is none. */
  taskOf: (key: string) => Promise<{ id: string; key: string }>;
  /** The caller's open cards. */
  cards: () => Promise<{ id: string; title: string }[]>;
  steer: (task: string, words: string, image: TurnImage) => Promise<{ ok: boolean; text?: string }>;
  /** Words to the first mate as `talk_to_first_mate` sends them, waiting `seconds` for its reply. */
  talk: (
    words: string,
    image: TurnImage,
    card: string | undefined,
    seconds: number,
  ) => Promise<Record<string, unknown>>;
  now: () => number;
  /** How long an answer with words waits for the first mate's reply when the call names no wait_seconds. */
  waitSeconds: number;
};

export function screenshotDescription(allowed: { abilities: readonly ConnectorAbility[] }): string {
  // i18n-exempt: read by the connected program, never shown to a person
  return [
    "A picture of one screen as it is drawn this moment, answered as an image beside the screen's row: its computer, its front card and the picture's size.",
    "screen is a screen id screens lists, or the computer or phone it is on, by the name on shows or its own name, in any case, which takes the screen on view there, else the newest.",
    "With words, the same picture goes with them to the first mate as talk_to_first_mate sends them, about the card that screen shows, and the answer waits up to wait_seconds for its reply the same way; with to, a task's key, the words and the picture go to that task's crewmate as steer_task sends words.",
    "A phone, and a window on a build from before screen pictures, cannot take one yet and say so.",
    ...(allowed.abilities.includes("read")
      ? []
      : [
          "This program may not use it: a picture shows the words a screen draws, so it needs the read ability too, which the captain did not allow.",
        ]),
    ...(allowed.abilities.includes("talk")
      ? []
      : ["Sending a picture with words needs the talk ability, which this program does not hold."]),
  ].join(" ");
}

/**
 * The screen a word names: a screen's own id, else the computer or phone
 * it is on, by either of its names as `screens`' machine takes them, which
 * takes that computer's screen on view, else its newest, as `screens`
 * orders them, leaving out its pages in a browser, which take no picture.
 */
export function screenNamed(screens: ScreenView[], word: string): ScreenView {
  const byId = screens.find((one) => one.screen === word);
  if (byId) return byId;
  // A computer's name takes a picture of its window; a page in a browser has none to give.
  const [on] = onMachine(
    screens.filter((one) => one.kind !== "browser"),
    word,
  );
  if (on) return on;
  if (onMachine(screens, word).length > 0)
    throw new Error(
      `${word} shows pages in a browser alone, which Infinitary cannot take a picture of; screens lists the screens up now`,
    );
  const up = [...new Set(screens.map((one) => one.on))];
  throw new Error(
    up.length > 0
      ? `No screen ${word}; screens lists the screens up now, on ${up.join(", ")}`
      : `No screen ${word}; no window or phone shows the cards now`,
  );
}

export async function screenshot(
  ask: ScreenshotAsk,
  reach: ScreenshotReach,
): Promise<PicturedAnswer> {
  if (!reach.abilities.includes("read"))
    throw new Error(
      `${reach.service} was not allowed to read; a picture shows the words a screen draws, so screenshot needs read too`,
    );
  if (ask.words !== undefined && !reach.abilities.includes("talk"))
    throw new Error(
      `${reach.service} was not allowed to talk; sending a picture with words needs it, so take the picture without words`,
    );
  if (ask.to !== undefined && ask.words === undefined)
    throw new Error("to names where words go with the picture; give words too");
  if (!reach.picture) throw new Error("This first mate keeps no screens");
  const named = screenNamed(reach.screens(), ask.screen);
  // Found before the picture is taken, so a mistyped key takes none.
  const steered = ask.to !== undefined ? await reach.taskOf(ask.to) : undefined;
  const { picture, view } = await reach.picture(named.screen);
  const takenAt = new Date(reach.now()).toISOString();
  const card = view.card ? (await reach.cards()).find((one) => one.id === view.card) : undefined;
  const image: TurnImage = {
    mimeType: picture.mimeType,
    data: picture.data,
    name: `${view.on.slice(0, 100)} screen.${picture.mimeType === "image/png" ? "png" : "jpg"}`,
  };
  let sent: Record<string, unknown> | undefined;
  if (ask.words !== undefined && steered) {
    const done = await reach.steer(steered.id, ask.words, image);
    // i18n-exempt: answered to the connected program, never shown to a person
    sent = done.ok
      ? { task: steered.key, steered: "yes" }
      : { task: steered.key, steered: "no", why: done.text ?? "Refused." };
  } else if (ask.words !== undefined)
    sent = await reach.talk(
      ask.words,
      image,
      view.card ?? undefined,
      ask.wait_seconds ?? reach.waitSeconds,
    );
  return new PicturedAnswer(
    {
      screen: view.screen,
      on: view.on,
      kind: view.kind,
      visible: view.visible,
      card: card ? { id: card.id, title: card.title } : view.card,
      picture: {
        mime_type: picture.mimeType,
        width: picture.width,
        height: picture.height,
        taken_at: takenAt,
      },
      ...(sent ? { sent } : {}),
    },
    [{ mimeType: picture.mimeType, data: picture.data }],
  );
}
