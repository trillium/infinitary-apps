import { cardVersion } from "@shared/cardButtonWords";
import { MOVE_WORDS } from "@shared/fork_screenMoves";
import { z } from "zod";
import { buttonsOf, questionsAskedOf } from "./connectorCardViews";
import { WHO_ALLOWS } from "./connectorConsentWords";
import type { Card, ConnectorHost } from "./connectorTools";
import { headingsOn } from "./fork_screenMovesTool";
import { CALL_WAIT_SECONDS, text } from "./fork_toolParts";
import { PicturedAnswer } from "./screenshotTool";
import {
  SCREENS_DESCRIPTION,
  type ScreensAsked,
  screensAnswer,
  screensArguments,
} from "./screensTool";
import { ToolRefused } from "./toolRefusals";

/**
 * Fork: the `screens` and `show_card` tools (docs/screens.md, "What a
 * program does with them"): what each screen shows now, and a card brought
 * to the front of one. `screensTool.ts` makes the answer `screens` gives.
 */

export type ScreensReach = {
  host: Pick<ConnectorHost, "dispatch" | "holds" | "picture">;
  /** The screens this first mate keeps; throws in words when it keeps none. */
  screens: () => NonNullable<ConnectorHost["screens"]>;
  readsCards: (service: string) => boolean;
  cards: (service: string) => Promise<Card[]>;
  /** Refuses a card the service may not see, or one a screen draws only on a run card. */
  openCard: (id: string, service: string) => Promise<Card>;
  /** The card's whole contents, as `card` reads them with full. */
  fullCard: (card: Card, service: string) => Record<string, unknown>;
  now: () => number;
};

/** How long show_card waits for the screen to say it shows the card, in milliseconds. */
const SHOWN_WAIT_MS = 5_000;

export function screensTools(reach: ScreensReach) {
  return [
    {
      name: "screens",
      ability: "screens" as const,
      description: SCREENS_DESCRIPTION,
      input: z.strictObject({
        ...screensArguments,
        after: z.number().int().nonnegative().optional(),
        wait_seconds: z.number().int().min(0).max(CALL_WAIT_SECONDS).optional(),
      }),
      run: async (
        input: ScreensAsked & { after?: number; wait_seconds?: number },
        caller: { service: string },
      ) => {
        const card = input.include?.card === true;
        const pictured = input.include?.screenshot === true;
        const headings = input.include?.headings === true;
        if (headings && !reach.readsCards(caller.service))
          throw new ToolRefused(MOVE_WORDS.needsRead(caller.service));
        // Every refusal comes before the wait, so a refused call never holds the program for wait_seconds.
        if ((card || pictured) && !reach.readsCards(caller.service))
          throw new ToolRefused(
            `${caller.service} was not allowed to read cards, which include ${pictured ? `${card ? "card and screenshot need" : "screenshot needs"}, since a picture shows every word a screen draws` : "card needs"}; ${WHO_ALLOWS}, in Infinitary's Settings, Integrations. Without include, screens names each front card by its id.`,
          );
        if (pictured && !reach.host.picture)
          throw new ToolRefused("This first mate takes no pictures of its screens");
        const screens = reach.screens();
        if (input.after !== undefined && input.wait_seconds)
          await screens.changedAfter(input.after, input.wait_seconds * 1000);
        const { answer, images } = await screensAnswer(
          {
            ...(input.machine !== undefined ? { machine: input.machine } : {}),
            ...(input.screen !== undefined ? { screen: input.screen } : {}),
            pictured,
            headings,
          },
          {
            screens,
            cards: reach.readsCards(caller.service) ? () => reach.cards(caller.service) : undefined,
            cardRow: (open) =>
              card
                ? reach.fullCard(open, caller.service)
                : {
                    id: open.id,
                    title: open.title,
                    version: cardVersion(open),
                    actions: buttonsOf(open, reach.host.holds(open.id)),
                    questions: questionsAskedOf(open),
                  },
            picture: reach.host.picture,
            now: reach.now,
            moves: {
              keyOf: async (id: string) =>
                ((await reach.host.dispatch("inf:tasks:detail", [id])) as { key: string }).key,
              headings: (screen: string) =>
                headingsOn(
                  { dispatch: reach.host.dispatch, refused: (m) => new ToolRefused(m) },
                  screen,
                ),
            },
          },
        );
        return images ? new PicturedAnswer(answer, images) : answer;
      },
    },
    {
      name: "show_card",
      ability: "screens" as const,
      description:
        "Brings an open card to the front of one screen that screens lists, and answers once that screen says it shows it.",
      input: z.strictObject({ screen: text(64), card: text(256) }),
      run: async (input: { screen: string; card: string }, caller: { service: string }) => {
        const screens = reach.screens();
        const target = () => screens.list().find((one) => one.screen === input.screen);
        if (!target())
          throw new ToolRefused(`No screen ${input.screen}; screens lists the screens up now`);
        const pinned = target()?.pinned;
        if (pinned && pinned.by !== caller.service)
          throw new ToolRefused(MOVE_WORDS.pinnedBy(pinned.by));
        // A screen draws a card a run card lists only on the run card.
        await reach.openCard(input.card, caller.service);
        if (target()?.card === input.card)
          return { screen: input.screen, card: input.card, shown: "already" };
        screens.front(input.screen, input.card);
        // A real clock, not the service's own (`ConnectorHost.now`): the wait is for the screen.
        const until = Date.now() + SHOWN_WAIT_MS;
        while (target()?.card !== input.card && Date.now() < until)
          await screens.changedAfter(screens.revision(), until - Date.now());
        return target()?.card === input.card
          ? { screen: input.screen, card: input.card, shown: "yes" }
          : {
              screen: input.screen,
              card: input.card,
              shown: "not yet",
              note: "The screen was asked but has not said it shows the card; screens says what it shows now.",
            };
      },
    },
  ];
}
