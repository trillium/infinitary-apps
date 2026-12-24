import type { ConnectorHost } from "./connectorTools";
import { ToolRefused } from "./toolRefusals";

/** The `task_button` presses that put a task on the captain's fast path, or take it off. */
export const FAST_PATH_BUTTONS = ["fast_path", "leave_fast_path"] as const;

/**
 * The captain's fast path press for a connected program (`task_button`,
 * docs/connector.md): written through `inf:task:fast-path` as the captain
 * does, and refused while Settings, Appearance, Fast path buttons is off.
 */
export async function fastPathButton(
  host: Pick<ConnectorHost, "dispatch">,
  task: { id: string },
  input: { key: string; button: string },
) {
  const look = (await host.dispatch("inf:settings:appearance:get", [])) as {
    fastPathPresses?: boolean;
  };
  if (look.fastPathPresses === false)
    // i18n-exempt: served to a connected program, which reads English
    throw new ToolRefused(
      "The fast path buttons are off in Settings, Appearance, Fast path buttons, so this does nothing until the captain turns them on.",
    );
  const done = (await host.dispatch("inf:task:fast-path", [
    task.id,
    input.button === "fast_path",
  ])) as { ok: boolean; changed?: boolean; text?: string };
  // i18n-exempt: served to a connected program, which reads English
  if (!done.ok) throw new ToolRefused(done.text ?? "Refused.");
  return { task: input.key, [input.button]: done.changed === false ? "already" : "yes" };
}
