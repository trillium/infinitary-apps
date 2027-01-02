import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { disposableCustody } from "../../../tests/helpers/disposableCustody";
import {
  destination,
  listensEverywhere,
  move,
  oldHome,
  ROOMY,
  VERSION,
} from "../../../tests/helpers/homeMoveHarness";
import { fixture, INPUT } from "../../../tests/helpers/settingsHome";
import { asAPagePress, pagePressesAskDevicesWhen } from "../fork_pagePress";
import { HOME_ARRIVING_DIR, IncomingHomeMove } from "./arriving";
import { moveSecretsHost } from "./secrets";
import { HOME_MOVE_WORDS } from "./words";

// Intent: the fork's Page approvals part of the plan the captain approved for
// "I can do all the consent things from any device that I determine is a part
// of my network": a move pressed on a web view page never starts with the
// Secrets left behind, where nobody could add them again before it began.
// Its Ready list blocks until the move is started where a person can approve;
// the first mate's own window reads as before. Real Ready list, Secrets owner
// and destination, over disposable custody.
// Real git in the old home's projects, which the Ready list reads, as readyList.test.ts does.
vi.setConfig({ testTimeout: 10_000 });
afterEach(() => pagePressesAskDevicesWhen(() => true));

// The move's git runs at the test run's own priority, as readyList.test.ts holds it.
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

describe("the Ready list for a move pressed on a web view page", () => {
  const list = async () => {
    const f = fixture();
    await f.settings.put(INPUT);
    const old = oldHome();
    const to = destination();
    to.incoming = new IncomingHomeMove({
      homeData: to.homeData,
      arrivingDir: join(to.homeData, "work", HOME_ARRIVING_DIR),
      homeDir: to.homeDir,
      claudeDir: null,
      appVersion: VERSION,
      addresses: () => ["192.168.1.30:47213"],
      reach: listensEverywhere(() => ["192.168.1.30:47213"]),
      background: true,
      free: () => ROOMY,
      startHome: async () => true,
      lock: disposableCustody(),
      log: () => {},
    });
    const { outgoing } = move(old, to, {
      secretsKept: () => true,
      secretsGoTo: () => false,
      moveSecrets: moveSecretsHost(old.userData, f.settings, () => true),
    });
    return outgoing;
  };

  it("blocks the move rather than start it with the Secrets left behind, and lets the first mate's own window go on", async () => {
    const outgoing = await list();

    const page = await asAPagePress(() => outgoing.ready("mini"));
    const blocks = page.gaps.filter((gap) => gap.level === "blocks");
    expect(blocks).toEqual([
      {
        id: "secrets-page",
        level: "blocks",
        text: HOME_MOVE_WORDS.secretsPageApprove("Mac mini"),
      },
    ]);

    // Only the blocking line speaks of the Secrets, not the note that they stay and are added again.
    expect(page.gaps.some((gap) => gap.id === "secrets")).toBe(false);

    const own = await outgoing.ready("mini");
    expect(own.gaps.filter((gap) => gap.level === "blocks")).toEqual([]);
  });
});
