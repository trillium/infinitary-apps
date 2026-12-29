import { expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { appPathsFor } from "../paths";
import { AccountVault } from "./accountVault";
import { fixture, input, vaults } from "./customApiAccountsFixture";
import { PiAccountBackend } from "./piAccountBackend";

// FORK-471, part local-server-presets: a preset's lines are kept to Simple work only,
// and the connection's Save names them to the slot record before its models are first served.

it("Save hands the lines the form kept to Simple work only to the slot record, by provider, before the account is listed", async () => {
  const api = await fixture();
  const kept: { provider: string; ids: readonly string[]; listed: number }[] = [];
  const paths = appPathsFor(scratchDir("custom-account-store-"));
  const pi = new PiAccountBackend();
  pi.custom.keep = (provider, ids) => kept.push({ provider, ids, listed: world.list().length });
  const world = AccountVault.create(paths, { pi });
  vaults.push(world);
  const { mode: _mode, ...rest } = input(api.baseUrl);
  const connected = await world.customConnect({
    ...rest,
    models: [
      { id: "operator-model", context: 65536, output: 1024 },
      { id: "plain-model", context: 65536, output: 1024 },
    ],
    // A name the form no longer holds is let go.
    simpleOnlyModels: ["operator-model", "removed-model"],
  });
  const draftId = connected.view?.draftId ?? "";
  await world.customCheck(draftId, "operator-model");
  await world.customCheck(draftId, "plain-model");
  const account = await world.customSave(draftId, false);

  expect(kept).toEqual([{ provider: account.providerId, ids: ["operator-model"], listed: 0 }]);
});
