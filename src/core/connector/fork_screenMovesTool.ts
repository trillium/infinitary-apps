import {
  type At,
  encodeMove,
  MOVE_WORDS,
  type PlaceAnswer,
  placeAnswerSchema,
  SCREEN_MOVE_COMMANDS,
  type ScreenMove,
} from "@shared/fork_screenMoves";
import type { WindowRunResult } from "@shared/windowRun";
import { z } from "zod";
import type { Screens } from "../devices/screens";

/**
 * The `show` and `scroll` tools, and the window run that `screens`'
 * headings use (docs/screens.md, "Moving what a screen shows"). Each is one
 * window run of a `screen.*` command whose target carries the move, so it
 * reaches a window or a web view page by the id `screens` lists, whichever
 * process serves it (`src/core/windowRunChannels.ts`).
 */

/** What the moves need of the connector. */
export type MovesHost = {
  dispatch: (channel: string, args: unknown[]) => Promise<unknown>;
  screens: () => Pick<Screens, "list" | "revision" | "changedAfter">;
  /** Whether the person's switch lets programs move screens. */
  on: () => boolean;
  /** Refuses a card the asking service may not see; returns when it may. */
  seesCard: (card: string, service: string) => Promise<unknown>;
  /** Refuses a task the asking service may not see; answers its key. */
  seesTask: (task: string, service: string) => Promise<string>;
  refused: (message: string) => Error;
};

const text = (max: number) => z.string().min(1).max(max);

const pointArguments = {
  fraction: z.number().min(0).max(1).optional().describe("How far down, from 0 (top) to 1 (end)"),
  heading: text(120).optional().describe("The words of a heading, in any case"),
  anchor: text(100).optional().describe("The id of an element, without the #"),
  edge: z.enum(["top", "end"]).optional().describe("The top or the end"),
};

type PointAsked = { fraction?: number; heading?: string; anchor?: string; edge?: "top" | "end" };

/** The one point an ask names, or null when it names none or several. */
export function pointOf(asked: PointAsked): At | null {
  const points: At[] = [
    ...(asked.fraction !== undefined ? [{ fraction: asked.fraction }] : []),
    ...(asked.heading !== undefined ? [{ heading: asked.heading }] : []),
    ...(asked.anchor !== undefined ? [{ anchor: asked.anchor.replace(/^#/, "") }] : []),
    ...(asked.edge !== undefined ? [{ edge: asked.edge }] : []),
  ];
  return points.length === 1 ? (points[0] ?? null) : null;
}

// i18n-exempt: read by the connected program, never shown to a person
export const SHOW_DESCRIPTION = [
  "Opens a card, or a task's record, in front on one screen that screens lists, whether a window or a web view page, and answers where it is and how far down.",
  'screen is the id a screens row names; card is an open card\'s id, or task is a task\'s key with an optional tab (info, timeline, cards, files, activity, crewmate or browser): {"screen": "page-ab12", "task": "FORK-1804", "tab": "timeline"}.',
  "pin true holds it in front against cards that hold their place and another program's show, until the person presses a key, clicks or taps on that screen, or you show again with pin false, or the card closes; another program's show is refused naming who pinned it.",
  'at goes to a point once it shows, as scroll does: {"at": {"heading": "Risk"}}. show_card does only the card, without a pin.',
].join(" ");

// i18n-exempt: read by the connected program, never shown to a person
export const SCROLL_DESCRIPTION = [
  "Scrolls the card or record in front on one screen to a point, smoothly, and answers the place once it stops: top and bottom as fractions from 0 to 1, whether it is at the end, and the heading in view.",
  'Name one point: fraction ({"fraction": 0.5}), heading (its words, in any case), anchor (an element\'s id) or edge ("top" or "end").',
  "It opens closed sections above the point, leaves a little space above it and marks it briefly. instant cuts the scroll; the person's Reduce Motion cuts it too, and their wheel or a key stops it where it is.",
  "A heading in a card's page is found by its words; an anchor in a card's page is found when it is a heading's id.",
].join(" ");

/** The window run of one move on one screen: its answer, or the screen's refusal in words. */
export async function runMove(
  host: Pick<MovesHost, "dispatch" | "refused">,
  screen: string,
  move: ScreenMove,
): Promise<{ message: string; value?: PlaceAnswer }> {
  const command =
    move.move === "show"
      ? SCREEN_MOVE_COMMANDS.show
      : move.move === "scroll"
        ? SCREEN_MOVE_COMMANDS.scroll
        : SCREEN_MOVE_COMMANDS.place;
  const result = (await host.dispatch("inf:window:run", [
    command,
    false,
    screen,
    encodeMove(move),
  ])) as WindowRunResult;
  if (!result.ran) throw host.refused(result.message);
  const value = placeAnswerSchema.safeParse(result.value);
  return { message: result.message, ...(value.success ? { value: value.data } : {}) };
}

/** Every heading of one screen's front card or record, asked of the screen live. */
export async function headingsOn(
  host: Pick<MovesHost, "dispatch" | "refused">,
  screen: string,
): Promise<NonNullable<PlaceAnswer["headings"]>> {
  const { value } = await runMove(host, screen, { move: "place", headings: true });
  return value?.headings ?? [];
}

/** A screen that is up, by the id a row names, or the refusal in words. */
function screenUp(host: MovesHost, screen: string) {
  const found = host
    .screens()
    .list()
    .find((one) => one.screen === screen);
  // i18n-exempt: read by the connected program, never shown to a person
  if (!found) throw host.refused(`No screen ${screen}; screens lists the screens up now`);
  return found;
}

/** The tools, each served in the `screens` ability and refused in words while the person's switch is off. */
export function screenMoveTools(host: MovesHost) {
  return [
    {
      name: "show",
      ability: "screens" as const,
      description: SHOW_DESCRIPTION,
      input: z.strictObject({
        screen: text(80),
        card: text(256).optional(),
        task: text(64).optional(),
        tab: text(64).optional(),
        pin: z.boolean().optional(),
        at: z.strictObject(pointArguments).optional(),
        instant: z.boolean().optional(),
      }),
      run: async (
        input: {
          screen: string;
          card?: string;
          task?: string;
          tab?: string;
          pin?: boolean;
          at?: PointAsked;
          instant?: boolean;
        },
        caller: { service: string },
      ) => {
        if (!host.on()) throw host.refused(MOVE_WORDS.off);
        if ((input.card === undefined) === (input.task === undefined))
          throw host.refused(MOVE_WORDS.needsCardOrTask);
        const at = input.at ? pointOf(input.at) : undefined;
        if (input.at && !at) throw host.refused(MOVE_WORDS.oneOf);
        const before = screenUp(host, input.screen);
        if (before.pinned && before.pinned.by !== caller.service)
          throw host.refused(MOVE_WORDS.pinnedBy(before.pinned.by));
        if (input.card !== undefined) await host.seesCard(input.card, caller.service);
        const key =
          input.task !== undefined ? await host.seesTask(input.task, caller.service) : undefined;
        const { message, value } = await runMove(host, input.screen, {
          move: "show",
          by: caller.service,
          ...(input.card !== undefined ? { card: input.card } : {}),
          ...(key !== undefined ? { task: key } : {}),
          ...(input.tab !== undefined ? { tab: input.tab } : {}),
          ...(input.pin !== undefined ? { pin: input.pin } : {}),
          ...(at ? { at } : {}),
          ...(input.instant ? { instant: true } : {}),
        });
        return { screen: input.screen, result: message, ...(value ?? {}) };
      },
    },
    {
      name: "scroll",
      ability: "screens" as const,
      description: SCROLL_DESCRIPTION,
      input: z.strictObject({
        screen: text(80),
        ...pointArguments,
        instant: z.boolean().optional(),
      }),
      run: async (
        input: { screen: string; instant?: boolean } & PointAsked,
        caller: { service: string },
      ) => {
        if (!host.on()) throw host.refused(MOVE_WORDS.off);
        const to = pointOf(input);
        if (!to) throw host.refused(MOVE_WORDS.oneOf);
        screenUp(host, input.screen);
        const { message, value } = await runMove(host, input.screen, {
          move: "scroll",
          by: caller.service,
          to,
          ...(input.instant ? { instant: true } : {}),
        });
        return { screen: input.screen, result: message, ...(value ?? {}) };
      },
    },
  ];
}
