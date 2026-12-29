import { join } from "node:path";
import { claimLink } from "@core/devices/dial";
import { JoinedHome } from "@core/devices/joinedHome";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { otherMac, stopEachTest } from "../../tests/helpers/shellStandIns";
import { viewShell } from "../../tests/helpers/viewShell";

/**
 * The door a window opens for `infinitary-axi` while it controls a first mate
 * on another Mac, and only then (FORK-435 door-everywhere (1); docs/view.md,
 * "The command door on a controlling Mac"): the shell opens it in a view,
 * closes it before this Mac's own first mate starts and at quit, and never
 * leaves one over the first mate's files.
 */

stopEachTest();

type Opened = { closed: number };

/** A stand-in for the app's door factory, counting each door it opened and closed. */
function door(slow?: Promise<void>): {
  opened: Opened[];
  factory: () => Promise<{ close(): void }>;
} {
  const opened: Opened[] = [];
  return {
    opened,
    factory: async () => {
      const made: Opened = { closed: 0 };
      if (slow) await slow;
      opened.push(made);
      return {
        close: () => {
          made.closed += 1;
        },
      };
    },
  };
}

async function joinedDir(): Promise<string> {
  const pro = await otherMac();
  const dir = join(scratchDir("infinitary-shell-"), "joined");
  new JoinedHome(dir).join(
    await claimLink(await pro.link(), { kind: "view", name: "MacBook Air" }),
    Date.UTC(2026, 9, 3, 14, 6),
  );
  return dir;
}

describe("the window's own door and the shell's modes", () => {
  it("opens a door in a view and closes it when this Mac's own first mate comes back", async () => {
    const stand = door();
    const air = viewShell(await joinedDir(), undefined, { windowDoor: stand.factory });
    await air.shell.start();
    await air.until(() => stand.opened.length === 1);
    expect(stand.opened[0]?.closed).toBe(0);
    expect(air.startCore).not.toHaveBeenCalled();

    await air.shell.leave();
    expect(stand.opened[0]?.closed).toBe(1);
    // This Mac runs a first mate now, which owns the folder: no second door opens.
    expect(stand.opened).toHaveLength(1);
  });

  it("waits for a door still opening before it starts this Mac's own first mate, then closes it", async () => {
    let finish = () => {};
    const stand = door(new Promise<void>((resolve) => (finish = resolve)));
    const air = viewShell(await joinedDir(), undefined, { windowDoor: stand.factory });
    await air.shell.start();
    const left = air.shell.leave();
    // The first mate here would write its own door files: nothing starts while the window's door is half open.
    for (let turn = 0; turn < 100; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    expect(air.startCore).not.toHaveBeenCalled();
    finish();
    await left;
    expect(air.startCore).toHaveBeenCalledTimes(1);
    expect(stand.opened).toHaveLength(1);
    expect(stand.opened[0]?.closed).toBe(1);
  });

  it("closes the door at quit", async () => {
    const stand = door();
    const air = viewShell(await joinedDir(), undefined, { windowDoor: stand.factory });
    await air.shell.start();
    await air.until(() => stand.opened.length === 1);
    await air.shell.dispose();
    expect(stand.opened[0]?.closed).toBe(1);
  });

  it("opens no door while this Mac runs its own first mate", async () => {
    const stand = door();
    const air = viewShell(undefined, undefined, { windowDoor: stand.factory });
    await air.shell.start();
    expect(stand.opened).toEqual([]);
  });
});
