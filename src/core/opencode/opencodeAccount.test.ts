import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { STARTER_SLOTS } from "@shared/modelSlots";
import { OPENCODE_FREE_PROVIDER_ID } from "@shared/opencode";
import type { PlacedEventRecord } from "@shared/work";
import { expect, it } from "vitest";
import type { OpenCodeStandInScenario } from "../../../tests/helpers/opencodeStandIn";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { eventsForHome } from "../antigravity/placedContract";
import { appPathsFor } from "../paths";
import { AccountVault } from "../pi/accountVault";
import { OpenCodeAuthBackend, readOffered } from "./opencodeAuth";
import { resolveOpencodeExecutable } from "./opencodeExecutable";
import { isAllowedOpenCodeModel, OPENCODE_FREE_MODELS, OpenCodeOffers } from "./opencodeModels";
import { checkOpenCodeSave } from "./placedContract";

/** Intent: the approved OpenCode plan. A stand-in speaks the program's protocol. */

const STAND_IN = join(import.meta.dirname, "../../../tests/helpers/opencodeStandIn.ts");

function connect(scenario: OpenCodeStandInScenario) {
  const home = scratchDir("infinitary-opencode-account-");
  const dir = join(home, "account");
  mkdirSync(dir);
  const scenarioPath = join(home, "scenario.json");
  const logPath = join(home, "log.jsonl");
  writeFileSync(scenarioPath, JSON.stringify(scenario));
  const configs: string[] = [];
  const backend = new OpenCodeAuthBackend({
    env: () => ({ HOME: home, PATH: process.env.PATH }),
    program: (env) => {
      const configDir = env.OPENCODE_CONFIG_DIR;
      if (configDir) configs.push(readFileSync(join(configDir, "opencode.json"), "utf8"));
      return { command: process.execPath, args: [STAND_IN, scenarioPath, logPath] };
    },
  });
  const login = () =>
    backend.login({ providerId: OPENCODE_FREE_PROVIDER_ID, type: "oauth", dir } as Parameters<
      OpenCodeAuthBackend["login"]
    >[0]);
  return { dir, login, configs };
}

it("keeps only the listed models the program offered, checked on the session's settings (approved OpenCode plan)", async () => {
  const { dir, login, configs } = connect({
    signedIn: true,
    offered: [
      { value: "opencode/hy4-flash-free", name: "Hy4 flash Free" },
      { value: "opencode/nemotron-3.5-lightning-free", name: "Nemotron 3.5 Lightning Free" },
      { value: "other/mimo-v2.6-flash-free", name: "Someone else's MiMo" },
    ],
  });
  await login();
  expect(readOffered(dir)).toEqual([{ id: "hy4-flash-free", name: "Hy4 flash Free" }]);
  expect(JSON.parse(configs[0] ?? "{}").policies).toContainEqual({
    action: "provider.use",
    resource: "*",
    effect: "deny",
  });
  // The scratch folder, with the copied sign-in's database, is gone.
  expect(readdirSync(dir)).toEqual(["offered.json"]);
});

it("keeps Big Pickle where a build from before the project gate never reads it (docs/saved-data-compatibility.md)", async () => {
  const { dir, login } = connect({
    offered: [
      { value: "opencode/big-pickle", name: "Big Pickle" },
      { value: "opencode/hy4-flash-free", name: "Hy4 flash Free" },
    ],
  });
  await login();
  expect(readOffered(dir)?.map((model) => model.id)).toEqual(["hy4-flash-free", "big-pickle"]);
  // Such a build reads `models` alone and runs whatever it lists on any project.
  const saved = JSON.parse(readFileSync(join(dir, "offered.json"), "utf8"));
  expect(saved.models.map((model: { id: string }) => model.id)).toEqual(["hy4-flash-free"]);
});

it.each(["update", "set"] as const)(
  "keeps the list the program tells after its first, by its %s answer (approved OpenCode plan)",
  async (via) => {
    const hy4 = { value: "opencode/hy4-flash-free", name: "Hy4 flash Free" };
    const ember = { value: "opencode/muse-ember-1.1-free", name: "Muse Ember 1.1 Free" };
    const { dir, login } = connect({ offered: [hy4], later: { offered: [hy4, ember], via } });
    await login();
    expect(readOffered(dir)?.map((model) => model.id)).toEqual([
      "hy4-flash-free",
      "muse-ember-1.1-free",
    ]);
  },
);

it("tells a program too old as too old, and leaves no folder behind (approved OpenCode plan)", async () => {
  const { dir, login } = connect({ version: "2.4.0", signedIn: true });
  await expect(login()).rejects.toThrow(/2\.5\.1/);
  expect(readdirSync(dir)).toEqual([]);
});

it("keeps an offer with no listed model as empty (approved OpenCode plan)", () => {
  const offers = new OpenCodeOffers();
  offers.note("a", [{ id: "opencode/hy4-flash-free", name: "Hy4" }]);
  offers.note("a", [
    { id: "opencode/nemotron-3.5-lightning-free", name: "Nemotron 3.5 Lightning Free" },
  ]);
  expect(offers.models("a")).toEqual([]);
});

it("takes another provider's model with a listed id as unlisted (approved OpenCode plan)", () => {
  expect(isAllowedOpenCodeModel("opencode/hy4-flash-free")).toBe(true);
  expect(isAllowedOpenCodeModel("other/hy4-flash-free")).toBe(false);
});

it("looks for the program in the plan's folders, in its order (approved OpenCode plan)", () => {
  const seen: string[] = [];
  const look = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform) => {
    seen.length = 0;
    resolveOpencodeExecutable(env, {
      platform,
      isExecutable: (path) => {
        seen.push(path);
        return false;
      },
    });
    return [...seen];
  };
  expect(look({ HOME: "/h", PATH: "/p" }, "darwin")).toEqual([
    "/h/.opencode/bin/opencode",
    "/opt/homebrew/bin/opencode",
    "/usr/local/bin/opencode",
    "/h/.local/bin/opencode",
    "/p/opencode",
  ]);
  expect(look({ USERPROFILE: "C:\\u", PATH: "" }, "win32")).toEqual([
    "C:\\u\\.opencode\\bin\\opencode.exe",
  ]);
});

it("places every listed model at Simple when the provider is turned on (approved OpenCode plan)", () => {
  expect(STARTER_SLOTS[OPENCODE_FREE_PROVIDER_ID]).toEqual(
    Object.fromEntries(OPENCODE_FREE_MODELS.map((model) => [model.id, ["low"]])),
  );
});

it("sends an older home no OpenCode turn, and holds its save while one is unsent (approved OpenCode plan)", () => {
  const record = {
    seq: 1,
    event: { type: "turn_ended", state: { backend: "opencode" } },
  } as unknown as PlacedEventRecord;
  const queue = { state: { kept: 0 }, through: 0, synced: 1, outbox: [record] };
  expect(eventsForHome(queue, true, false)).toEqual([]);
  expect(eventsForHome(queue, true, true)).toEqual([record]);
  expect(() => checkOpenCodeSave([{ ...queue, backend: "opencode", removed: false }])).toThrow(
    m.commandHomeUpdate(),
  );
});

it("leaves a row whose provider a build does not know with no route, as an older build reads this one (docs/saved-data-compatibility.md)", () => {
  const paths = appPathsFor(scratchDir("infinitary-opencode-registry-"));
  mkdirSync(paths.accountsDir, { recursive: true, mode: 0o700 });
  const row = {
    id: "acct_new",
    providerId: "a-provider-from-a-later-build",
    kind: "oauth",
    label: "Later",
    enabled: true,
    createdAt: 1,
  };
  writeFileSync(
    join(paths.accountsDir, "registry.json"),
    JSON.stringify({ version: 1, accounts: [row], pins: {} }),
  );
  const vault = AccountVault.create(paths, {});
  expect(vault.get("acct_new")?.providerId).toBe(row.providerId);
  expect(vault.backendIdOf("acct_new")).toBe("pi");
  vault.setEnabled("acct_new", false);
  const kept = JSON.parse(readFileSync(join(paths.accountsDir, "registry.json"), "utf8"));
  expect(kept.accounts[0].providerId).toBe(row.providerId);
});
