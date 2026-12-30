import type { CardPlace } from "@shared/cardPlace";
import {
  ALLOWED_NAMES,
  type AllowedName,
  CONNECTOR_ABILITIES,
  CONSENT_KINDS,
  type ConnectorServiceView,
} from "@shared/connector";
import { ACCOUNT_FLAGS } from "@shared/fork_accountCommandWords";
import {
  HERE_SCREEN,
  WINDOW_RUN_WORDS,
  type WINDOW_TARGETS,
  type WindowCommands,
  type WindowRunResult,
} from "@shared/windowRun";
import { AxiError } from "axi-sdk-js";
import { INFINITARY_COMMAND as C } from "../integrations/commandWords";
import type { CaptainConnection } from "./captainCommands";
import type { AxiArguments, AxiCommand } from "./cli";
import { ACCOUNT_DESCRIPTION, ACCOUNT_USAGE, accountCommand } from "./fork_accountCommands";

/**
 * The fork's `window`, `program` and `card open` commands of `infinitary-axi`, built from the helpers every
 * captain command reads, refuses and prints with, so they answer as the others do.
 */
export type CaptainHelpers = {
  invalid: (message: string, help?: string[]) => never;
  read: <T = unknown>(
    connection: CaptainConnection,
    command: string,
    channel: string,
    args?: unknown[],
  ) => Promise<T>;
  listed: (
    name: string,
    all: Record<string, unknown>[],
    fields: string[],
    args: AxiArguments,
    empty: string,
    options?: { whole?: boolean },
  ) => Record<string, unknown>;
  printed: (args: AxiArguments, data: Record<string, unknown>, help: string[]) => string;
  verbOf: (args: AxiArguments, verbs: readonly string[], noun: string) => string;
  one: (args: AxiArguments, what: string, usage: string) => string;
};

type CommandRun = (args: AxiArguments, connection: CaptainConnection) => Promise<string>;

/** `createdAt` is milliseconds since the epoch, as the open cards keep it. */
export type OpenableCard = { id: string; title: string; createdAt?: number };

/** `card open`'s part of the card command's usage line. */
// i18n-exempt: a terminal command's usage, never shown in the window
export const CARD_OPEN_VERB = "open --newest [--on <screen>]";
// i18n-exempt: a terminal command's usage, never shown in the window
const CARD_OPEN_USAGE = `card ${CARD_OPEN_VERB}`;

const CARD_OPEN_FLAGS = ["--newest", "--on"] as const;

const GO_TO_CARD = "cards.go-to" satisfies keyof typeof WINDOW_TARGETS;

/**
 * The card created last among those the window can go to: on the stack or
 * put aside. A card waiting off the stack, a row inside an automation card
 * and an ended card are left out, since the window refuses to go to them.
 * Of two made at the same moment, the one the stack lists first wins.
 */
function newestOpenable(
  cards: readonly OpenableCard[],
  places: ReadonlyMap<string, CardPlace>,
): OpenableCard | undefined {
  let newest: OpenableCard | undefined;
  for (const card of cards) {
    const place = places.get(card.id)?.place;
    if (place !== "on_stack" && place !== "aside") continue;
    if (!newest || (card.createdAt ?? 0) > (newest.createdAt ?? 0)) newest = card;
  }
  return newest;
}

export const WINDOW_USAGE =
  "window [commands | run <id> [--target <card id | task key | panel id>] [--on <screen>] [--front]] [--on <screen>] [--json]";

export const PROGRAM_USAGE =
  "program [list | show <name> | allow <name> [<ability or consent>]... | clear <name> <ability or consent>...] [--json]";

export function windowProgramCommands({
  invalid,
  read,
  listed,
  printed,
  verbOf,
  one,
}: CaptainHelpers): {
  windowRun: CommandRun;
  program: CommandRun;
  /**
   * The commands the fork registers whole, spread into the captain's
   * commands at `program`'s place so a new one adds no line there.
   */
  own: (cwd: string) => Record<string, AxiCommand<CaptainConnection>>;
  cardOpen: (
    args: AxiArguments,
    connection: CaptainConnection,
    cards: readonly OpenableCard[],
    places: ReadonlyMap<string, CardPlace>,
  ) => Promise<string>;
  cardOpenFlags: (verb: string, args: AxiArguments) => void;
} {
  /**
   * One window command on a screen, through the core's `inf:window:run`; a
   * caller's mistake, an id, target or screen no screen has, exits 2, and a
   * screen that is not open, or its refusal, exits 1.
   */
  async function runOnScreen(
    connection: CaptainConnection,
    command: string,
    asked: unknown[],
  ): Promise<void> {
    const result = await read<WindowRunResult>(connection, command, "inf:window:run", asked);
    if (!result.ran) {
      if (result.why === "unknown") invalid(result.message);
      throw new AxiError(result.message, "REFUSED");
    }
  }

  /**
   * A screen's window, moved by name: `commands` lists what `run` takes, `run`
   * does one as pressing its key or choosing it in command search would, and
   * says "ran" or the screen's own words for why not (docs/axi-commands.md,
   * "Infinitary from your terminal"). `--on` names the screen: here (this
   * computer's), a computer's name, iphone, phone:<name>, browser, or a window's or web
   * view page's screen id (docs/screens.md, "A run on a screen"). A caller's
   * mistake, an id or target no screen has, exits 2; a screen that is not
   * open, or its refusal, exits 1.
   */
  async function windowRun(args: AxiArguments, connection: CaptainConnection): Promise<string> {
    const verb = verbOf(args, ["commands", "run"], "window");
    const onFlag = args.flags["--on"];
    const on = typeof onFlag === "string" ? onFlag : undefined;
    if (verb === "commands") {
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (args.positional.length > 1) invalid("window commands takes no words");
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (args.flags["--front"] === true) invalid("--front belongs to window run");
      // i18n-exempt: a terminal command's answer, never shown in the window
      if (args.flags["--target"] !== undefined) invalid("--target belongs to window run");
      const { commands, unknownScreen } = await read<WindowCommands>(
        connection,
        "window",
        "inf:window:commands",
        on ? [on] : [],
      );
      if (unknownScreen !== undefined) invalid(unknownScreen);
      return printed(
        args,
        listed(
          "commands",
          commands.map((row) => ({
            id: row.id,
            label: row.label,
            panel: row.panel ?? "",
            keys: (row.keys ?? []).join(" "),
            takes: row.takes ?? "",
            now: row.refusal ?? "ready",
          })),
          ["id", "label", "panel", "keys", "takes", "now"],
          args,
          // i18n-exempt: a terminal command's answer, never shown in the window
          "0 window commands",
          { whole: true },
        ),
        // i18n-exempt: a terminal command's answer, never shown in the window
        [`Run one with: ${C} window run <id>`],
      );
    }
    // i18n-exempt: a terminal command's answer, never shown in the window
    const id = one(args, "command id", WINDOW_USAGE);
    const targetFlag = args.flags["--target"];
    const target = typeof targetFlag === "string" ? targetFlag : undefined;
    // Words are sent only when a caller names them: an older home refuses the extra ones.
    const asked: unknown[] =
      target !== undefined
        ? [id, args.flags["--front"] === true, on ?? "here", target]
        : on !== undefined
          ? [id, args.flags["--front"] === true, on]
          : args.flags["--front"] === true
            ? [id, true]
            : [id];
    await runOnScreen(connection, "window", asked);
    return printed(args, { window: id, result: WINDOW_RUN_WORDS.ran }, []);
  }

  /** Refuses `card open`'s own flags on another card verb, before anything is read. */
  function cardOpenFlags(verb: string, args: AxiArguments): void {
    if (verb === "open") return;
    for (const flag of CARD_OPEN_FLAGS)
      if (args.flags[flag] !== undefined)
        // i18n-exempt: a terminal command's answer, never shown in the window
        invalid(`${flag} goes with card open only`, [`Usage: ${C} ${CARD_OPEN_USAGE}`]);
  }

  /**
   * Opens the card created last on a screen's window, as its Go to a card
   * would, after bringing that window to the front: a card opened behind
   * other windows shows nobody anything. `--on` names the screen as `window
   * run` does, and the default is the window of the computer the command
   * runs on, so on a computer whose window controls another first mate it
   * opens there (docs/axi-commands.md, "Infinitary from your terminal").
   * No card to open is an answer, and no window is asked.
   */
  async function cardOpen(
    args: AxiArguments,
    connection: CaptainConnection,
    cards: readonly OpenableCard[],
    places: ReadonlyMap<string, CardPlace>,
  ): Promise<string> {
    // i18n-exempt: a terminal command's answer, never shown in the window
    const usage = [`Usage: ${C} ${CARD_OPEN_USAGE}`];
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (args.positional.length > 1) invalid("card open takes no card id", usage);
    // i18n-exempt: a terminal command's answer, never shown in the window
    if (args.flags["--newest"] !== true) invalid("card open takes --newest", usage);
    const onFlag = args.flags["--on"];
    const newest = newestOpenable(cards, places);
    if (!newest)
      // i18n-exempt: a terminal command's answer, never shown in the window
      return printed(args, { opened: "nothing", cards: "0 cards on your stack or put aside" }, []);
    await runOnScreen(connection, "card", [
      GO_TO_CARD,
      true,
      typeof onFlag === "string" ? onFlag : HERE_SCREEN,
      newest.id,
    ]);
    // i18n-exempt: a terminal command's answer, never shown in the window
    return printed(
      args,
      {
        opened: newest.id,
        title: newest.title,
        created: newest.createdAt === undefined ? "" : new Date(newest.createdAt).toISOString(),
        result: WINDOW_RUN_WORDS.ran,
      },
      [`${C} card show ${newest.id}`],
    );
  }

  /** The programs connected through `mcp`, and what each may do (docs/connector.md, "An admin program"). */
  async function program(args: AxiArguments, connection: CaptainConnection): Promise<string> {
    const verb = verbOf(args, ["list", "show", "allow", "clear"], "program");
    const rowOf = (one: ConnectorServiceView) => ({
      name: one.name,
      state: one.paused ? "paused" : one.state,
      abilities: one.abilities.join(", "),
      consents: one.grants.join(", "),
      ...(one.project ? { project: one.project } : {}),
      last_used: one.lastUsedAt === undefined ? "" : new Date(one.lastUsedAt).toISOString(),
    });
    const programsIn = (view: { connectors?: ConnectorServiceView[] }) =>
      (view.connectors ?? []).map(rowOf);
    if (verb === "list") {
      const rows = programsIn(await read(connection, "program", "inf:integrations:list"));
      // i18n-exempt: the command answers in English, as its usage line does
      return printed(
        args,
        listed(
          "programs",
          rows,
          ["name", "state", "abilities", "consents"],
          args,
          "0 programs have connected",
        ),
        [`${C} program allow <name> <ability or consent>`],
      );
    }
    const [name, ...names] = args.positional.slice(1);
    // i18n-exempt: the command answers in English, as its usage line does
    if (!name) invalid(`${verb} takes a program's name`, [`Usage: ${C} ${PROGRAM_USAGE}`]);
    const rowIn = (view: { connectors?: ConnectorServiceView[] }) => {
      const found = programsIn(view).find((one) => one.name === name);
      // i18n-exempt: the command answers in English, as its usage line does
      if (!found) throw new AxiError(`No program ${name}`, "REFUSED", [`${C} program list`]);
      // i18n-exempt: the command answers in English, as its usage line does
      return printed(args, found, [
        verb === "clear"
          ? `${C} program allow ${name} <ability or consent>`
          : `${C} program clear ${name} <ability or consent>`,
      ]);
    };
    if (verb === "show") return rowIn(await read(connection, "program", "inf:integrations:list"));
    const unknown = names.filter((one) => !(ALLOWED_NAMES as readonly string[]).includes(one));
    if (unknown.length > 0 || (verb === "clear" && names.length === 0))
      // i18n-exempt: the command answers in English, as its usage line does
      invalid(
        unknown.length > 0
          ? `No ability or consent is called ${unknown.join(" or ")}, so nothing changed`
          : "clear takes the abilities and consents to take away",
        [`Abilities: ${CONNECTOR_ABILITIES.join(", ")}`, `Consents: ${CONSENT_KINDS.join(", ")}`],
      );
    const chosen = [...new Set(names)] as AllowedName[];
    return rowIn(
      await read(connection, "program", "inf:connector:allowed", [
        name,
        verb === "allow" ? { add: chosen, remove: [] } : { add: [], remove: chosen },
      ]),
    );
  }

  const account = accountCommand({ invalid, read, listed, printed, verbOf, one });
  const own = (cwd: string): Record<string, AxiCommand<CaptainConnection>> => ({
    account: {
      usage: ACCOUNT_USAGE,
      description: ACCOUNT_DESCRIPTION,
      flags: ACCOUNT_FLAGS,
      run: (args, connection) => account(args, connection, cwd),
    },
    program: {
      usage: PROGRAM_USAGE,
      // i18n-exempt: a terminal command's help, never shown in the window
      description: `The programs connected through ${C} mcp, what each may do and the consents it presses: list them, show one, allow one more abilities or consents by name, or clear some. allow also lets in a program that has not connected yet or that you answered Not now, with every ability unless you name some. The consent connector makes a program an admin, which lets others in and sets what they may do itself. What you change holds on the program's next call. It is kept in connector/connector.json in Infinitary's data folder, where the app also reads an edit made while it runs. Abilities: ${CONNECTOR_ABILITIES.join(", ")}. Consents: ${CONSENT_KINDS.join(", ")}.`,
      flags: { "--limit": "value", "--fields": "value", "--json": "switch" },
      run: program,
    },
  });
  return { windowRun, program, cardOpen, cardOpenFlags, own };
}
