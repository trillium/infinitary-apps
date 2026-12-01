import { resolveSettings } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  accountDir,
  accountRef,
  fakeClient,
  fakeStore,
} from "../../../tests/helpers/claudeAuthDoubles";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { readClaudeAccess } from "./claudeAccess";
import { ClaudeAuthBackend } from "./claudeAuth";
import { registerSetupTokenPool } from "./claudeSetupToken";

describe("ClaudeAuthBackend on the app's token pool", () => {
  afterEach(() => {
    registerSetupTokenPool(undefined);
    vi.unstubAllEnvs();
  });

  it("reads a pool stepping to another token as the same login, so a spent account stays spent", async () => {
    vi.stubEnv("CLAUDE_CONFIG_DIR", scratchDir("infinitary-claude-access-none-"));
    const store = accountDir("access-setup-token-pool");
    let token = "sk-ant-oat01-setup-token-not-a-real-token-0123456789";
    const backend = new ClaudeAuthBackend({
      run: fakeClient().run,
      available: () => true,
      readStore: fakeStore,
      configDir: () => store,
      access: () => readClaudeAccess((options) => resolveSettings({ ...options })),
      setupToken: async () => token,
    });
    registerSetupTokenPool({ read: async () => token, refuse: () => false, login: "mel\0a" });
    const before = (await backend.health(accountRef(store))).stamp?.login;
    token = "sk-ant-oat01-a-second-pooled-token-not-real-9876543210";
    const after = (await backend.health(accountRef(store))).stamp?.login;
    expect(before).toMatch(/^access:[0-9a-f]{16}$/);
    expect(after).toBe(before);
  });

  it("reads a token added or replaced in the pool as a new login, so a held account gets its turn again", async () => {
    vi.stubEnv("CLAUDE_CONFIG_DIR", scratchDir("infinitary-claude-access-none-"));
    const store = accountDir("access-setup-token-pool-edit");
    const backend = new ClaudeAuthBackend({
      run: fakeClient().run,
      available: () => true,
      readStore: fakeStore,
      configDir: () => store,
      access: () => readClaudeAccess((options) => resolveSettings({ ...options })),
      setupToken: async () => "sk-ant-oat01-setup-token-not-a-real-token-0123456789",
    });
    const stamp = async (login: string) => {
      registerSetupTokenPool({ read: async () => undefined, refuse: () => false, login });
      return (await backend.health(accountRef(store))).stamp?.login;
    };
    const before = await stamp("mel\0ref-1");
    expect(await stamp("mel\0ref-2")).not.toBe(before);
    expect(await stamp("mel\0ref-1\nshared\0ref-3")).not.toBe(before);
  });
});
