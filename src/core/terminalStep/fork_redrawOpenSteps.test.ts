import type { DeviceView } from "@shared/devices";
import type { RequiredAction } from "@shared/requiredActions";
import { describe, expect, it, vi } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import { CARD_COMMANDS_ANYWHERE } from "../connection/terminalStepCompatibility";
import { REQUIRED_ACTION_TERMINAL } from "../orchestrator/requiredActionCard";
import { seedTask } from "../tasks/seedTask";
import { cardCommandsHome } from "./fork_cardCommandsHome";
import { startTerminalSteps } from "./startTerminalSteps";

// FORK-1305, the captain's choice on the review's label question: "Redraw open
// step cards when a named computer connects or leaves", so a button's label
// (Run on <computer>) never names a computer the press would not use.

fakeCrewTimersEachTest();

const BUILD_BOX = { id: "dev-1", name: "Build box", kind: "work", system: "macos" };

const ACTION: RequiredAction = {
  id: "rebuild",
  target: "the build box",
  title: "Rebuild the build box's system",
  consequence: "Until then the build box keeps its old system.",
  instructions: ["Run it."],
  criterion: "darwin-rebuild exits with status 0.",
  prerequisites: [],
  completion: { kind: "terminal" },
  terminal: { command: "sudo darwin-rebuild switch --flake .#build-box", on: [BUILD_BOX.id] },
};

function start(declare: boolean) {
  const h = setup(fakeCrewmate());
  let versionHeard: (deviceId: string, version: null) => void = () => {};
  startTerminalSteps({
    homeName: () => "Studio",
    tasks: h.tasks,
    supervisor: h.supervisor,
    devices: { list: () => [BUILD_BOX as unknown as DeviceView] },
    workDevices: {
      ask: () => Promise.resolve(undefined),
      version: () => ({ contract: "1.0.0", takesWork: true, changes: [CARD_COMMANDS_ANYWHERE] }),
      onVersion: (listener) => {
        versionHeard = listener;
        return () => {};
      },
    },
    settings: { getCardCommands: () => ({ on: true, terminals: {} }), setCardCommands: () => {} },
    standIns: {},
    tell: () => {},
  });
  seedTask(h.tasks, { id: "nix-source", title: "Add a flake input", status: "completed" });
  if (declare)
    h.tasks.delivery.declareRequiredActions(
      "nix-source",
      { cardId: "card-nix-1", offerId: "offer-1", actions: [ACTION] },
      true,
    );
  const redraw = vi.spyOn(h.supervisor.cards, "scheduleBroadcast");
  return { redraw, leave: () => versionHeard(BUILD_BOX.id, null) };
}

describe("a step card's button names the computer the press would use", () => {
  it("is drawn again when a computer it names connects or leaves", () => {
    const { redraw, leave } = start(true);
    leave();
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("is drawn again when the switch changes", async () => {
    const { redraw } = start(true);
    await cardCommandsHome()?.change({ on: false });
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("leaves the stack alone when no step is open", () => {
    const { redraw, leave } = start(false);
    leave();
    expect(redraw).not.toHaveBeenCalled();
  });
});

void REQUIRED_ACTION_TERMINAL;
