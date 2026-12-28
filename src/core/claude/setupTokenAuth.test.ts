import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { describe, expect, it } from "vitest";
import {
  accountDir,
  accountRef,
  bridge,
  fakeClient,
} from "../../../tests/helpers/claudeAuthClient";
import { ClaudeAuthBackend } from "./claudeAuth";
import { SetupTokenMissing } from "./setupTokens";

/**
 * A setup-token file account's health, Try again and Disconnect
 * (docs/claude-client.md). The token is a made-up string.
 */
describe("a setup-token file account", () => {
  const file = "ada@example.com.token";

  function tokenAccount(name: string) {
    const store = accountDir(name);
    const tokens = accountDir(`${name}-files`);
    writeFileSync(join(store, "setup-token.json"), `${JSON.stringify({ file })}\n`, {
      mode: 0o600,
    });
    writeFileSync(join(tokens, file), "sk-ant-oat01-file-token\n", { mode: 0o600 });
    return { store, tokens };
  }

  it("reads degraded when the client cannot read the file's descriptor", async () => {
    const { store, tokens } = tokenAccount("token-health");
    const backend = new ClaudeAuthBackend({
      client: async () => ({ state: "ready", executable: "claude", version: "2.1.336" }),
      setupTokenDir: tokens,
    });
    const health = await backend.health(accountRef(store));
    expect(health).toMatchObject({
      state: "degraded",
      reason: "client_outdated",
      detail: m.accountsSetupTokenClient(),
    });
  });

  it("re-reads the file on Try again and does not start a sign-in", async () => {
    const { store, tokens } = tokenAccount("token-again");
    const client = fakeClient();
    const relay = bridge();
    const backend = new ClaudeAuthBackend({
      run: client.run,
      available: () => true,
      setupTokenDir: tokens,
    });
    await backend.login({ ...accountRef(store), type: "api_key", bridge: relay, again: true });
    expect(client.calls).toEqual([]);
    expect(relay.prompts).toEqual([]);
  });

  it("refuses Try again when the token file is missing", async () => {
    const { store, tokens } = tokenAccount("token-missing");
    unlinkSync(join(tokens, file));
    const client = fakeClient();
    const relay = bridge();
    const backend = new ClaudeAuthBackend({
      run: client.run,
      available: () => true,
      setupTokenDir: tokens,
    });
    await expect(
      backend.login({ ...accountRef(store), type: "api_key", bridge: relay, again: true }),
    ).rejects.toBeInstanceOf(SetupTokenMissing);
    expect(client.calls).toEqual([]);
    expect(relay.prompts).toEqual([]);
  });

  it("signs the set-aside login out and removes its folder", async () => {
    const store = accountDir("token-out");
    const aside = join(dirname(store), ".claude-infinitary-aside");
    const own = join(dirname(store), ".claude-infinitary-token");
    mkdirSync(aside, { mode: 0o700 });
    mkdirSync(own, { mode: 0o700 });
    writeFileSync(
      join(store, "claude-folder.json"),
      `${JSON.stringify({ version: 1, configDir: own })}\n`,
    );
    writeFileSync(
      join(store, "setup-token.json"),
      `${JSON.stringify({ file, loginFolder: aside })}\n`,
    );
    const client = fakeClient();
    const backend = new ClaudeAuthBackend({ run: client.run, available: () => true });
    await backend.logout(accountRef(store));
    expect(client.calls.some((call) => call.configDir === aside && call.args[1] === "logout")).toBe(
      true,
    );
    expect(existsSync(aside)).toBe(false);
  });
});
