import { savedCardOverlaySchema } from "@shared/cardOverlay";
import type { HostAct } from "@shared/fork_hostActs";
import { savedKeymapSchema } from "@shared/keymap";
import { WINDOW_RUN_WORDS, type WindowRunAnswer, type WindowRunAsk } from "@shared/windowRun";
import { useShellStore } from "./store";

/**
 * Fork: what the window does for a window open ask (`answerWindowRun`): the
 * place a connected program's press opens, as the captain's own click opens
 * it, or an act of this window's own program that a program holding admin
 * controls asked for (docs/helper/fork_admin-controls.md, "The window's own
 * program"). Each act is the request this window's Settings or notice sends
 * itself, so the program's own checks answer it and a refusal comes back in
 * its words.
 */

/** A read's answer, or `null` for an act that answers nothing worth keeping. */
async function runHostAct(host: HostAct): Promise<unknown> {
  const api = window.infinitary;
  const [first] = host.args;
  switch (host.act) {
    case "app.quit":
      return api.app.quit();
    case "app.stop-command":
      return { stopped: await api.app.stopCommand() };
    case "app.restart-command":
      return { restarted: await api.app.restartCommand() };
    case "first-mates.read":
      return api.devices.firstMates();
    case "first-mate.leave":
      return api.devices.leave(typeof first === "string" ? first : undefined);
    case "first-mate.show":
      return api.devices.showFirstMate(String(first));
    case "keys.read":
      return api.keyboard.keymap();
    case "keys.save":
      return api.keyboard.save(savedKeymapSchema.parse(first));
    case "overlay.read":
      return api.cardOverlay.settings();
    case "overlay.set":
      return api.cardOverlay.set(savedCardOverlaySchema.parse(first));
    case "private-details.read":
      return { shown: useShellStore.getState().privateDetailsShown };
    case "private-details.set":
      useShellStore.getState().setPrivateDetailsShown(first === true);
      return { shown: first === true };
  }
}

export async function answerWindowOpen(
  ask: Extract<WindowRunAsk, { kind: "open" }>,
): Promise<WindowRunAnswer> {
  if (ask.host) {
    const value = await runHostAct(ask.host);
    return {
      ran: true,
      message: WINDOW_RUN_WORDS.ran,
      // A request that answers nothing still says the window ran it.
      value: JSON.parse(JSON.stringify(value ?? null)),
    };
  }
  if (ask.effect) await useShellStore.getState().openEffect(ask.effect);
  return { ran: true, message: WINDOW_RUN_WORDS.ran };
}
