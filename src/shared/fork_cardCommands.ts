import { z } from "zod";

/**
 * Run a card's command from any window (docs/required-actions.md, "Run on a
 * computer from any window"): the switch Settings, Devices keeps, the
 * terminal each computer opens it in, and which computer a press uses.
 */
export const CARD_TERMINALS = ["herdr", "wezterm", "iterm", "system"] as const;
export const cardTerminalSchema = z.enum(CARD_TERMINALS);
export type CardTerminal = z.infer<typeof cardTerminalSchema>;

/** What Settings, Devices keeps on the home: on until turned off, and the terminal the person picked per computer. */
export const cardCommandsSavedSchema = z.strictObject({
  on: z.boolean(),
  terminals: z.record(z.string().min(1).max(128), cardTerminalSchema),
});
export type CardCommandsSaved = z.infer<typeof cardCommandsSavedSchema>;
export const DEFAULT_CARD_COMMANDS: CardCommandsSaved = { on: true, terminals: {} };

/** One computer's row in the group: what it has installed and the terminal its presses open. */
export const cardCommandsComputerSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  connected: z.boolean(),
  /** Whether its Infinitary lists the change, so it can take the order at all. */
  current: z.boolean(),
  installed: z.array(cardTerminalSchema),
  terminal: cardTerminalSchema,
});
export const cardCommandsViewSchema = z.strictObject({
  on: z.boolean(),
  computers: z.array(cardCommandsComputerSchema),
});
export type CardCommandsView = z.infer<typeof cardCommandsViewSchema>;

/** One change to the group: its switch, or one computer's terminal. */
export const cardCommandsChangeSchema = z.union([
  z.strictObject({ on: z.boolean() }),
  z.strictObject({ computer: z.string().min(1).max(128), terminal: cardTerminalSchema }),
]);
export type CardCommandsChange = z.infer<typeof cardCommandsChangeSchema>;

/** Herdr when the computer has it (the fork's default), else WezTerm, else the system's own. */
export function defaultTerminal(installed: readonly CardTerminal[]): CardTerminal {
  if (installed.includes("herdr")) return "herdr";
  return installed.includes("wezterm") ? "wezterm" : "system";
}

/** A computer a press may open on, as the home reads it now. */
export type CardComputerState = { id: string; name: string; connected: boolean; current: boolean };

/**
 * The computer a press opens on: the one the person sits at, else the first
 * the step names that is connected and current, else the first connected
 * (which answers that it needs an update), else the first it names (which
 * answers that it is not connected). The button's label and the press read
 * the same choice, so the label names where the command runs.
 */
export function pickComputer(
  on: readonly string[],
  here: readonly string[],
  states: (id: string) => CardComputerState | undefined,
): CardComputerState | undefined {
  const known = on.map(states).filter((state): state is CardComputerState => !!state);
  const near = known.find((state) => here.includes(state.id));
  if (near) return near;
  return (
    known.find((state) => state.connected && state.current) ??
    known.find((state) => state.connected) ??
    known[0]
  );
}
