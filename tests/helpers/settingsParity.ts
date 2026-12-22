import { rmSync } from "node:fs";
import type { ActionName } from "@shared/actions";
import type { DeviceView } from "@shared/devices";
import { type Core, startCore } from "../../src/core/index";
import { createAppTools } from "../../src/core/pi/appTools";
import { catalogRefreshesSettled } from "../../src/core/pi/modelRuntime";
import { fakeHost, quotaFixture } from "./bootedCore";
import { scratchDir } from "./scratchDirs";

/**
 * The whole core for a Settings parity file: a scratch home, no task browser, and the
 * quota fixture. Each file that uses it starts and stops its own core.
 */
export async function startParityCore(): Promise<{ core: Core; userDataDir: string }> {
  const userDataDir = scratchDir("infinitary-parity-");
  process.env.PI_OFFLINE = "1";
  quotaFixture("infinitary-parity-quota-", []);
  const core = await startCore({
    ...fakeHost(userDataDir).host,
    browser: {
      open: async () => {
        throw new Error("Settings must not open a task browser.");
      },
    },
  });
  return { core, userDataDir };
}

export async function stopParityCore(core: Core | undefined, userDataDir: string) {
  await core?.dispose();
  await core?.services.workspace.poolSettled();
  await core?.services.workspace.deletionsSettled();
  await catalogRefreshesSettled();
  rmSync(userDataDir, { recursive: true, force: true });
  delete process.env.INFINITARY_QUOTA_FIXTURE_DIR;
}

/** The first mate's app_change and app_state tools, and the Settings reads a test runs them with. */
export function parityTools(getCore: () => Core) {
  const tool = (name: "app_change" | "app_state") => {
    const found = createAppTools({
      dispatch: getCore().dispatch,
      actor: () => ({ kind: "firstmate", wake: "captain" }),
    }).find((each) => each.name === name);
    if (!found) throw new Error(`Missing ${name}`);
    return found;
  };
  const operations = () =>
    getCore()
      .services.tasks.list()
      .filter((task) => task.kind === "operation");
  /** Runs one action as the captain asked it; answers its reply and the Activity lines it left. */
  const asked = async (
    action: ActionName,
    value: Record<string, unknown>,
    evidence = "Please.",
  ) => {
    const before = new Set(operations().map((task) => task.id));
    const answer = await tool("app_change").run({ action, value, evidence });
    let reply: { action?: string; answer?: Record<string, unknown>; current?: unknown } = {};
    try {
      reply = JSON.parse(answer.text);
    } catch {
      throw new Error(`${action} was refused: ${answer.text}`);
    }
    return {
      reply,
      lines: operations()
        .filter((task) => !before.has(task.id))
        .map((task) => task.title),
    };
  };
  const appearance = () => getCore().dispatch("inf:settings:appearance:get", []);
  return { tool, operations, asked, appearance };
}

/** A computer as Settings lists it, with the fields a test names. */
export const device = (extra: Partial<DeviceView> = {}): DeviceView =>
  ({ id: "mini", kind: "mac", name: "Mac mini", inReach: true, ...extra }) as DeviceView;
