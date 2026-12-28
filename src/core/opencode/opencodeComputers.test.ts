import { expect, it } from "vitest";
import { openCodeStore } from "../../../tests/helpers/opencodeStore";
import type { ComputerAccounts } from "../helper/accounts";
import type { HeldForges } from "../helper/forges";
import { SignInHost } from "../helper/signIns";
import { OPENCODE_FREE_MODELS_CHANGE, OPENCODE_OPEN_SOURCE_MODELS_CHANGE } from "./placedContract";

/**
 * Intent: Big Pickle and the other free models whose providers may train on
 * prompts take only MIT open-source work, which only a home with the project
 * gate keeps them to: a computer that runs work never tells an older home it
 * serves one. Real parts: the computer's account vault with OpenCode turned
 * on and its sign-ins report. Stand-in: the OpenCode program, which speaks
 * its protocol.
 */

async function computerServing(homeChanges: readonly string[]) {
  const { vault } = await openCodeStore([
    { value: "opencode/hy4-flash-free", name: "Hy4 flash Free" },
    { value: "opencode/big-pickle", name: "Big Pickle" },
  ]);
  const host = new SignInHost({
    accounts: {
      vault,
      providers: () => [],
      allowance: () => null,
      readAllowance: async () => null,
      setKeepGoingOnCredits: () => {},
      noteCutOff: () => {},
      close: () => {},
    } as unknown as ComputerAccounts,
    forges: { view: () => ({ signIns: [], hosts: [] }), cancel: () => {} } as unknown as HeldForges,
    tell: async () => ({ ok: true }),
    log: () => {},
    homeChanges: () => homeChanges,
  });
  const report = await host.list();
  return report.served?.flatMap((row) => row.models.map((model) => model.id));
}

it("tells a home without the project gate only the free models that do not train", async () => {
  expect(await computerServing([OPENCODE_FREE_MODELS_CHANGE])).toEqual(["hy4-flash-free"]);
});

it("tells a home with the project gate Big Pickle too", async () => {
  expect(
    await computerServing([OPENCODE_FREE_MODELS_CHANGE, OPENCODE_OPEN_SOURCE_MODELS_CHANGE]),
  ).toEqual(["hy4-flash-free", "big-pickle"]);
});
