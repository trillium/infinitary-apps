import type { Bindings, CommandSections, PanelCommand } from "@shared/keyboard";
import { thisDesktop } from "../design/core/desktop";
import { windowCommandLabels } from "./commandLabels";
import { commandRefusal } from "./commandRefusals";
import { type CommandRow, commandRows } from "./commandRows";
import { windowFacts } from "./shellCommands";
import type { ShellState } from "./store";

/**
 * The window's commands for what is typed, for command search and for the
 * list `infinitary-axi window commands` asks for, each with why it cannot
 * run in the window as `s` has it. One reading of the window answers for the
 * whole list: a reading searches the document dozens of times, so one for
 * each command held every key in command search for about 200 ms.
 */
export function windowCommandRows(
  query: string,
  s: ShellState,
  bindings: Bindings,
  panels: readonly PanelCommand[],
  sections: CommandSections,
): CommandRow[] {
  const facts = windowFacts(s);
  const refusal = (id: CommandRow["id"]) => commandRefusal(id, s, facts);
  const labels = windowCommandLabels();
  return commandRows(query, refusal, bindings, sections, panels, thisDesktop().keys, labels);
}
