import type { QuotaSnapshotView } from "@shared/quota";
import { describe, expect, it } from "vitest";
import { deviceComputer } from "../../src/core/computers/deviceComputer";
import { type HomeComputerOptions, homeComputer } from "../../src/core/computers/homeComputer";
import type { DeviceSignIns } from "../../src/core/devices/deviceSignIns";
import type { CrewSupervisor } from "../../src/core/orchestrator/crewSupervisor";
import { PROVIDER_FAILED_RETRY_LINE, type TypedWake } from "../../src/core/orchestrator/wakes";
import type { AccountVault } from "../../src/core/pi/accountVault";
import type { WorkDevices } from "../../src/core/placed/workDevices";
import { earlyResets } from "../../src/core/quota/earlyReset";
import { buildWindow } from "../../src/core/quota/pace";
import type { SettingsStore } from "../../src/core/storage/settingsStore";
import type { TaskService } from "../../src/core/tasks/taskService";

/**
 * Intent: the captain's ask of December 2026: "when a quota reading shows a
 * limit has reset earlier than it said, restart the work that limit stopped."
 *
 * The cases run in `src/core/placed/placedCutOff.test.ts` over its world, a
 * home and a joined computer with the real supervisor, connection and helper
 * between them. They are kept here because that file is upstream's: it hands
 * its world over in one line. Stand-ins are the world's Claude client and
 * clock, and the home's allowance reading, which each case writes.
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const LOGIN = "builder@example.com";

type Play = { kind: "ok" } | { kind: "no_headroom"; resetsAtMs: number; window?: string };

export type EarlyResetWorld = {
  home: {
    settings: SettingsStore;
    supervisor: CrewSupervisor;
    signIns: DeviceSignIns;
    devices: WorkDevices;
    tasks: TaskService;
    vault: AccountVault;
    wakes: TypedWake[];
  };
  clock: { now: () => number };
  claude: { turns: { kind: string; text: string }[]; play: (next: () => Play) => void };
  deviceId: string;
  computerVault: AccountVault;
  computerAccount: string;
  thisMacAccount: string;
  settle: () => Promise<void>;
  ticks: (total: number, step?: number) => Promise<void>;
  dispatch: (id: string, title: string, prompt: string) => Promise<void>;
};

/** The world with both computers signed in to one login, and the rule reading them. */
async function readBoth(world: (options: { login: string }) => Promise<EarlyResetWorld>) {
  const at = await world({ login: LOGIN });
  const { home } = at;
  let reading: QuotaSnapshotView | undefined;
  const here = homeComputer({
    vault: home.vault,
    homeQuota: {
      quota: { latest: () => reading },
      refusedForLimit: () => [],
      endSpentHold: (accountId: string, since: number) =>
        void home.vault.endSpentHold(accountId, since),
    },
    now: at.clock.now,
  } as unknown as HomeComputerOptions);
  const there = deviceComputer(
    {
      signIns: home.signIns,
      reachOf: () => "in-reach",
      versions: home.devices,
      copies: { copiesOn: () => ({}) as never },
      policies: { of: () => null as never },
      // The early reset reads no files, so a file order here is a bug: fail it loudly.
      orders: {
        ask: async (_deviceId: string, channel: string) => {
          throw new Error(`${channel} is not a file order an early reset makes`);
        },
      },
      now: at.clock.now,
    },
    at.deviceId,
  );
  const early = earlyResets({
    computers: { ids: () => [at.deviceId], at: (id) => (id === null ? here : there) },
    on: () => home.settings.getEarlyReset(),
    now: at.clock.now,
  });
  /** The home reads its own account of that login, `ago` before now, with these percents left. */
  const reads = async (left: { session: number; week: number }, ago = 0) => {
    const measuredAt = at.clock.now() - ago;
    const window = (id: string, label: string, percentRemaining: number, lasts: number) =>
      buildWindow({
        id,
        label,
        percentRemaining,
        resetsAtMs: measuredAt + lasts,
        now: measuredAt,
      });
    reading = {
      generatedAt: new Date(measuredAt).toISOString(),
      fetchedAt: measuredAt,
      providers: [
        {
          provider: "claude",
          label: "Claude",
          accountId: at.thisMacAccount,
          accountLabel: "Claude",
          status: "ok",
          stale: false,
          measuredAt,
          windows: [
            window("five_hour", "session", left.session, 4 * 60 * MINUTE),
            window("seven_day", "weekly", left.week, 6 * DAY),
          ],
        },
      ],
    };
    await early.read();
    await at.settle();
  };
  const idle = (taskId: string) => expect.poll(() => home.tasks.get(taskId)?.activity).toBe("idle");
  return {
    ...at,
    home,
    reads,
    idle,
    hold: () => at.computerVault.cutOff(at.computerAccount),
    answered: () => at.claude.turns.filter((turn) => turn.kind === "ok").map((turn) => turn.text),
    refused: () => at.claude.turns.filter((turn) => turn.kind === "no_headroom").length,
    providerWakes: () =>
      home.wakes
        .map((wake) => (wake.facts as { kind: string }).kind)
        .filter((kind) => kind.startsWith("provider-")),
  };
}

const ROOM = { session: 100, week: 98 };

export function earlyResetCases(
  world: (options: { login: string }) => Promise<EarlyResetWorld>,
): void {
  describe("a limit on another computer that reset before its named time", () => {
    it("lets the stopped task go on there by itself once the home reads the same login with room", async () => {
      const at = await readBoth(world);
      const stoppedAt = at.clock.now();
      const resetsAtMs = stoppedAt + 5 * DAY;
      let spent = true;
      at.claude.play(() =>
        spent ? { kind: "no_headroom", resetsAtMs, window: "seven_day" } : { kind: "ok" },
      );
      await at.dispatch("t1", "website footer", "Fix the footer.");
      await at.idle("t1");
      expect(at.hold()).toMatchObject({ class: "no_headroom", since: stoppedAt });
      spent = false;

      // Room read before the stop, the week still spent, and room after it with the switch off
      // each leave the task where it stopped.
      await at.ticks(20 * MINUTE, 5 * MINUTE);
      await at.reads(ROOM, 25 * MINUTE);
      await at.reads({ session: 100, week: 0 });
      at.home.settings.setEarlyReset(false);
      await at.reads(ROOM);
      expect(at.hold()).toBeDefined();
      expect(at.claude.turns).toHaveLength(1);

      at.home.settings.setEarlyReset(true);
      await at.reads(ROOM);
      // The brief went there on the refused turn, so the task goes on with the retry line alone.
      await expect.poll(at.answered).toEqual([PROVIDER_FAILED_RETRY_LINE]);
      expect(at.hold()).toBeUndefined();
      expect(at.clock.now()).toBeLessThan(resetsAtMs - 4 * DAY);
      expect(at.providerWakes()).toEqual(["provider-cut-off", "provider-back"]);
    });

    // The app has no cap on how many crewmates take a turn together. What it holds is one turn a
    // task, and nothing started that the captain put back in the backlog.
    it("gives each task it stopped one turn, and leaves one put back in the backlog there", async () => {
      const at = await readBoth(world);
      const { steer, hostOps } = at.home.supervisor;
      const resetsAtMs = at.clock.now() + 5 * DAY;
      let spent = false;
      at.claude.play(() =>
        spent ? { kind: "no_headroom", resetsAtMs, window: "seven_day" } : { kind: "ok" },
      );
      for (const [id, part] of [
        ["t1", "footer"],
        ["t2", "header"],
        ["t3", "menu"],
      ] as const) {
        await at.dispatch(id, `website ${part}`, `Fix the ${part}.`);
        await at.idle(id);
      }
      expect(at.answered()).toHaveLength(3);

      spent = true;
      await steer.steerCrewmate("t1", "Make the footer blue.", "captain");
      await expect.poll(at.refused).toBe(1);
      await at.settle();
      for (const [id, words] of [
        ["t2", "Make the header blue."],
        ["t3", "Make the menu blue."],
      ] as const)
        expect(await steer.steerCrewmate(id, words, "captain")).toBe("recorded-held");
      expect(
        hostOps.moveToBacklog("t3", { actor: "firstmate", via: "tool", decision: null }).ok,
      ).toBe(true);

      spent = false;
      await at.ticks(20 * MINUTE, 5 * MINUTE);
      await at.reads(ROOM);
      await expect.poll(() => at.answered().length).toBe(5);
      // Two more readings, well inside the ten minutes after which an idle crewmate is nudged.
      for (let reading = 0; reading < 2; reading += 1) {
        await at.ticks(2 * MINUTE);
        await at.reads(ROOM);
      }
      const since = at.answered().slice(3);
      expect(since).toEqual(
        expect.arrayContaining([
          PROVIDER_FAILED_RETRY_LINE,
          expect.stringContaining("Make the header blue."),
        ]),
      );
      expect(since).toHaveLength(2);
      expect(at.refused()).toBe(1);
      expect(at.home.supervisor.facts.inBacklog("t3")).toBe(true);
    });

    it("refused again for the same reset, it waits until that login has read spent and then room", async () => {
      const at = await readBoth(world);
      const resetsAtMs = at.clock.now() + 5 * DAY;
      let spent = true;
      at.claude.play(() =>
        spent ? { kind: "no_headroom", resetsAtMs, window: "seven_day" } : { kind: "ok" },
      );
      await at.dispatch("t1", "website footer", "Fix the footer.");
      await at.idle("t1");
      await at.ticks(15 * MINUTE, 5 * MINUTE);
      await at.reads(ROOM);
      await expect.poll(at.refused).toBe(2);

      // Three hours of readings that show room, half an hour apart.
      for (let reading = 0; reading < 6; reading += 1) {
        await at.ticks(30 * MINUTE, 30 * MINUTE);
        await at.reads(ROOM);
      }
      expect(at.refused()).toBe(2);
      expect(at.hold()).toMatchObject({ class: "no_headroom", resetsAt: resetsAtMs });

      spent = false;
      await at.reads({ session: 40, week: 0 });
      expect(at.claude.turns).toHaveLength(2);
      await at.ticks(15 * MINUTE, 15 * MINUTE);
      await at.reads(ROOM);
      await expect.poll(at.answered).toEqual([PROVIDER_FAILED_RETRY_LINE]);
    });
  });
}
