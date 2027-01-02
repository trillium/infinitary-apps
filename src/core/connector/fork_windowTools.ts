import { randomUUID } from "node:crypto";
import { cardVersion } from "@shared/cardButtonWords";
import { isScreenMoveCommand, MOVE_WORDS } from "@shared/fork_screenMoves";
import {
  WINDOW_PRESS_COMMANDS,
  WINDOW_SIZE_COMMANDS,
  type WindowCommands,
  type WindowRunResult,
} from "@shared/windowRun";
import { z } from "zod";
import { readVersion } from "./connectorCardViews";
import type { Card, ConnectorHost } from "./connectorTools";
import type { PressAsked } from "./fork_cardAnswerTools";
import { ROWS, text } from "./fork_toolParts";
import { ToolRefused } from "./toolRefusals";
import { ZOOM_WORDS } from "./zoomTool";

/**
 * Fork: the `window_commands` and `window_run` tools (docs/connector.md, "The
 * tools"): the commands a screen's window takes, and one run as its key would.
 */

export type WindowToolsReach = {
  host: Pick<ConnectorHost, "dispatch">;
  /** Whether the person's switch lets programs change a window's size. */
  zoomOn: () => boolean;
  /** Whether the service was allowed to answer cards. */
  answersCards: (service: string) => boolean;
  openCard: (id: string, service: string) => Promise<Card>;
  press: (service: string, input: PressAsked) => Promise<Record<string, unknown>>;
};

export function windowTools(reach: WindowToolsReach) {
  return [
    {
      name: "window_commands",
      ability: "commands" as const,
      description:
        "The commands a screen's window takes by id, each with its words, keys, what it takes (a card id, a task key or a panel id for window_run's target) and why it cannot run now. screen is here (this computer), a computer's name, iphone, phone:<name>, browser (the web view page used last), or the id of one window or web view page from screens (window-… or page-…).",
      input: z.strictObject({ screen: text(80).optional() }),
      run: async (input: { screen?: string }) => {
        const { commands, unknownScreen } = (await reach.host.dispatch(
          "inf:window:commands",
          input.screen ? [input.screen] : [],
        )) as WindowCommands;
        if (unknownScreen) throw new ToolRefused(unknownScreen);
        return {
          commands: commands.slice(0, ROWS * 20).map((one) => ({
            id: one.id,
            label: one.label,
            ...(one.keys?.length ? { keys: one.keys } : {}),
            ...(one.takes ? { takes: one.takes } : {}),
            now: one.refusal ?? "ready",
          })),
        };
      },
    },
    {
      name: "window_run",
      ability: "commands" as const,
      description:
        "Run a window command by id on a screen, as pressing its key would. Done, Decline and the numbered choices press the card's button as choose does, so they need the answer ability too and the same consents are checked. target names where a go-to command goes: a card id, a task key or a panel id.",
      input: z.strictObject({
        command: text(128),
        screen: text(80).optional(),
        target: text(256).optional(),
      }),
      run: async (
        input: { command: string; screen?: string; target?: string },
        caller: { service: string },
      ) => {
        const on = input.screen ?? "here";
        const ran = async (dry: boolean) =>
          (await reach.host.dispatch("inf:window:run", [
            input.command,
            false,
            on,
            input.target,
            ...(dry ? [true] : []),
          ])) as WindowRunResult;
        if (isScreenMoveCommand(input.command)) throw new ToolRefused(MOVE_WORDS.useTools);
        if (WINDOW_SIZE_COMMANDS.includes(input.command) && !reach.zoomOn())
          throw new ToolRefused(ZOOM_WORDS.off);
        if (WINDOW_PRESS_COMMANDS.includes(input.command)) {
          if (!reach.answersCards(caller.service))
            throw new ToolRefused(
              `${caller.service} was not allowed to answer; window_run ${input.command} presses a card's button as choose does, and choose is in that ability`,
            );
          const peeked = await ran(true);
          if (!peeked.press) throw new ToolRefused(peeked.message);
          const open = await reach.openCard(peeked.press.card, caller.service);
          if (peeked.press.action === undefined) {
            await reach.host.dispatch("inf:cards:note-done", [
              open.id,
              { id: `connector-${randomUUID()}`, ...readVersion(cardVersion(open)) },
            ]);
            return { screen: on, command: input.command, card: open.id, done: "yes" };
          }
          return {
            screen: on,
            command: input.command,
            ...(await reach.press(caller.service, {
              card: open.id,
              version: cardVersion(open),
              button: peeked.press.action,
            })),
          };
        }
        const done = await ran(false);
        if (!done.ran) throw new ToolRefused(done.message);
        return { screen: on, command: input.command, ran: "yes" };
      },
    },
  ];
}
