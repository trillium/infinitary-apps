import {
  ALLOWED_NAMES,
  type AllowedName,
  CONNECTOR_ABILITIES,
  CONSENT_KINDS,
  type ConnectorServiceView,
} from "@shared/connector";
import { WINDOW_RUN_WORDS, type WindowCommands, type WindowRunResult } from "@shared/windowRun";
import { AxiError } from "axi-sdk-js";
import { INFINITARY_COMMAND as C } from "../integrations/commandWords";
import type { CaptainConnection } from "./captainCommands";
import type { AxiArguments } from "./cli";

/**
 * The fork's `window` and `program` commands of `infinitary-axi`, built from the helpers every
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
}: CaptainHelpers): { windowRun: CommandRun; program: CommandRun } {
  /**
   * A screen's window, moved by name: `commands` lists what `run` takes, `run`
   * does one as pressing its key or choosing it in command search would, and
   * says "ran" or the screen's own words for why not (docs/axi-commands.md,
   * "Infinitary from your terminal"). `--on` names the screen: here (this
   * computer's), a computer's name, iphone, phone:<name> or browser. A caller's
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
    const result = await read<WindowRunResult>(connection, "window", "inf:window:run", asked);
    if (!result.ran) {
      if (result.why === "unknown") invalid(result.message);
      throw new AxiError(result.message, "REFUSED");
    }
    return printed(args, { window: id, result: WINDOW_RUN_WORDS.ran }, []);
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

  return { windowRun, program };
}
