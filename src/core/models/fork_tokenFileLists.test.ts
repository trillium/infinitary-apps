import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { QuotaSnapshotView } from "@shared/quota";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type AccountBackend, statusFromHealth } from "../accounts/accountBackend";
import { ClaudeAuthBackend } from "../claude/claudeAuth";
import type { ClaudeModelRow } from "../claude/claudeModelCatalog";
import { resetStoreLeasesForTest } from "../claude/claudeStoreLease";
import { DESCRIPTOR_CLIENT_FLOOR, readSetupTokenMarker } from "../claude/setupTokens";
import { allowanceRowProviderOf } from "../quota/catalog";
import { AccountSelector } from "../routing/accountRouter";
import { type AccountStore, createAccountStore } from "./accountStore";

/**
 * The goal this owns: a token-file Claude account lists the models the
 * installed Claude client serves, not only the shipped Claude list, so a
 * Claude model newer than the shipped list no longer drops it from the crew
 * pick for that model. On 2026-12-27 a build whose shipped list predated Opus
 * 5.6 and Sonnet 5.6 refused crew work on those two models with no eligible
 * account while a token-file account had room.
 */

/** That build's shipped Claude list (`claudeModels.ts` at e25d171607), which named neither. */
const { RUNNING_BUILD_LIST } = vi.hoisted(() => ({
  RUNNING_BUILD_LIST: [
    { id: "claude-fable-5-2", name: "Claude Fable 5.2" },
    { id: "claude-opus-5-5", name: "Claude Opus 5.5" },
    { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
    { id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
  ],
}));

vi.mock("../claude/claudeModels", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../claude/claudeModels")>()),
  CLAUDE_MODELS: RUNNING_BUILD_LIST,
  claudeModelName: (id: string | undefined) =>
    RUNNING_BUILD_LIST.find((model) => model.id === id)?.name,
  claudeAvailableModels: () =>
    RUNNING_BUILD_LIST.map((model) => ({ provider: CLAUDE_PROVIDER_ID, ...model })),
}));

afterEach(() => resetStoreLeasesForTest());

/**
 * The catalog the installed Claude Code 2.1.356 answered a signed-in
 * subscription with on 2026-12-22, row for row (`claudeModelCatalog.test.ts`
 * keeps the same reading).
 */
const SIGNED_IN_ROWS: ClaudeModelRow[] = [
  { value: "default", resolvedModel: "claude-opus-5-6", displayName: "Default (recommended)" },
  { value: "opus", resolvedModel: "claude-opus-5-6", displayName: "Opus 5.6" },
  { value: "fable", resolvedModel: "claude-fable-5-2", displayName: "Fable 5.2" },
  { value: "sonnet", resolvedModel: "claude-sonnet-5-6", displayName: "Sonnet 5.6" },
  { value: "haiku", resolvedModel: "claude-haiku-5-5", displayName: "Haiku 5.5" },
  { value: "claude-opus-5-5", resolvedModel: "claude-opus-5-5", displayName: "Opus 5.5" },
  { value: "claude-sonnet-5-5", resolvedModel: "claude-sonnet-5-5", displayName: "Sonnet 5.5" },
  { value: "claude-fable-5-1", resolvedModel: "claude-fable-5-1", displayName: "Fable 5.1" },
  {
    value: "claude-haiku-4-5-20251001",
    resolvedModel: "claude-haiku-4-5-20251001",
    displayName: "Haiku 4.5",
  },
  { value: "claude-sonnet-5", resolvedModel: "claude-sonnet-5", displayName: "Sonnet 5" },
  { value: "claude-opus-5", resolvedModel: "claude-opus-5", displayName: "Opus 5" },
  { value: "claude-fable-5", resolvedModel: "claude-fable-5", displayName: "Fable 5" },
  { value: "claude-opus-4-8", resolvedModel: "claude-opus-4-8", displayName: "Opus 4.8" },
  { value: "claude-opus-4-7", resolvedModel: "claude-opus-4-7", displayName: "Opus 4.7" },
  { value: "claude-opus-4-6", resolvedModel: "claude-opus-4-6", displayName: "Opus 4.6" },
];

/**
 * Claude Code 2.1.358's answer on 2026-12-28 with a setup token on
 * descriptor 3 in a folder with no login: its built-in picker, its served
 * catalog off for such a token.
 */
const TOKEN_PICKER_ROWS: ClaudeModelRow[] = [
  { value: "default", resolvedModel: "claude-sonnet-5-6", displayName: "Default (recommended)" },
  { value: "sonnet", resolvedModel: "claude-sonnet-5-6", displayName: "Sonnet" },
  { value: "fable", resolvedModel: "claude-fable-5-2", displayName: "Fable" },
  { value: "opus", resolvedModel: "claude-opus-5-6", displayName: "Opus" },
  { value: "haiku", resolvedModel: "claude-haiku-5-5", displayName: "Haiku" },
];

/** Claude Code 2.1.358's answer on 2026-12-28 in a folder with no login and no token: its built-in picker. */
const NO_LOGIN_ROWS: ClaudeModelRow[] = [
  { value: "default", resolvedModel: "claude-opus-5-6", displayName: "Default (recommended)" },
  { value: "opus", resolvedModel: "claude-opus-5-6", displayName: "Opus" },
  { value: "fable", resolvedModel: "claude-fable-5-2", displayName: "Fable" },
  { value: "sonnet", resolvedModel: "claude-sonnet-5-6", displayName: "Sonnet" },
  { value: "haiku", resolvedModel: "claude-haiku-5-5", displayName: "Haiku" },
];

const TOKEN = "sk-ant-oat01-fork-token-file-lists";

const bridge = { prompt: async () => "answer", notify: () => {}, openExternal: async () => {} };

/**
 * One computer's accounts: a Claude account signed in through its client, on
 * the Terminal's login, and one adopted from a token file, in a folder of its
 * own. The stand-in client answers as the installed one does: the signed-in
 * catalog on the Terminal's login, `handedToken` when handed the file's
 * token, and its built-in picker in a folder with no login.
 */
async function computer(handedToken: ClaudeModelRow[] = TOKEN_PICKER_ROWS) {
  const dir = scratchDir("infinitary-token-file-lists-");
  const tokens = join(dir, "claude-tokens");
  mkdirSync(tokens, { recursive: true, mode: 0o700 });
  writeFileSync(join(tokens, "ada@example.com.token"), `${TOKEN}\n`, { mode: 0o600 });
  const terminal = join(dir, ".claude");
  mkdirSync(terminal, { recursive: true, mode: 0o700 });
  const claude = new ClaudeAuthBackend({
    available: () => true,
    client: async () => ({
      state: "ready",
      executable: "claude",
      version: DESCRIPTOR_CLIENT_FLOOR,
    }),
    configDir: () => terminal,
    setupTokenDir: tokens,
    run: async () => ({ code: 0, stdout: "", stderr: "" }),
  });
  // A login that reads healthy with no keychain, bound as the real backend
  // binds each account; the token file's account reads its health from its
  // file, as the real backend reads it.
  const signedIn: AccountBackend = {
    id: claude.id,
    authTypes: () => ["oauth"],
    login: async () => {},
    logout: async () => undefined,
    health: async (account) =>
      readSetupTokenMarker(account.dir)
        ? claude.health(account)
        : {
            state: "healthy",
            authType: "oauth",
            stamp: { login: "terminal-login", written: "file:1", client: DESCRIPTOR_CLIENT_FLOOR },
          },
    renew: async () => ({ outcome: "renewed" }),
    status: async () => statusFromHealth({ state: "healthy", authType: "oauth" }),
    binding: (account) => claude.binding(account),
  };
  const store = createAccountStore(
    { accountsDir: join(dir, "accounts") },
    {
      backends: [signedIn],
      packaged: false,
      claudeConfigDir: () => terminal,
      claudeList: {
        read: async (configDir, _stop, token) =>
          configDir === terminal ? SIGNED_IN_ROWS : token === TOKEN ? handedToken : NO_LOGIN_ROWS,
        clientVersion: async () => DESCRIPTOR_CLIENT_FLOOR,
        commandSet: async () => false,
      },
      rail: { protectedIds: () => [] },
    },
  );
  const login = await store.vault.add(CLAUDE_PROVIDER_ID, "oauth", bridge);
  await store.vault.status(login.id, { refresh: true });
  await store.vault.setupTokens.adopt(tokens, terminal);
  const token = store.vault
    .list(CLAUDE_PROVIDER_ID)
    .find((account) => store.vault.setupTokens.has(account.id));
  if (!token) throw new Error("the token file was not adopted");
  await store.vault.status(token.id, { refresh: true });
  return { store, loginId: login.id, tokenId: token.id };
}

/** The readings the record held when the pick refused: the signed-in account spent, the token file's with room. */
function readings(loginId: string, tokenId: string): QuotaSnapshotView {
  const provider = allowanceRowProviderOf(CLAUDE_PROVIDER_ID) ?? CLAUDE_PROVIDER_ID;
  const row = (accountId: string, percent: number) => ({
    provider,
    label: "Claude",
    accountId,
    accountLabel: accountId,
    status: "ok" as const,
    stale: false,
    windows: [{ id: "weekly", label: "weekly", percentRemaining: percent }],
  });
  return {
    generatedAt: "2026-12-27T17:44:00Z",
    fetchedAt: Date.parse("2026-12-27T17:44:00Z"),
    providers: [row(loginId, 0), row(tokenId, 65)],
  };
}

const READS: [string, (store: AccountStore, tokenId: string) => Promise<unknown>][] = [
  ["a computer's own read of the account", (store, tokenId) => store.readAccount(tokenId)],
  ["this Mac's catalog pass", (store) => store.refreshCatalogs({ clientLists: true })],
  ["Check for new models on its row", (store, tokenId) => store.checkAccount(tokenId)],
];

/** The real pick over the store's accounts, as a crewmate's start asks it. */
function pick(store: AccountStore, loginId: string, tokenId: string, model: string) {
  const selector = new AccountSelector({
    pool: store.vault,
    quota: { latest: () => readings(loginId, tokenId) },
    accountModels: () => store.vault.availableModelsByAccount(),
    flagshipAccountId: () => null,
    decisions: { recordAccount: () => 0, latestRouting: () => undefined },
  });
  return selector.selectForSpawn("task-1", CLAUDE_PROVIDER_ID, { model });
}

describe("a token-file Claude account's model list", () => {
  it.each(READS)(
    "keeps the account in the crew pick for the picker's models and the shipped list's, after %s",
    async (_read, read) => {
      const { store, loginId, tokenId } = await computer();
      await store.served.refresh(loginId);
      await read(store, tokenId);

      // Opus 5.6 and Sonnet 5.6 are the picker's and not that build's; Opus 5.5 and Sonnet 5.5 the reverse.
      for (const model of [
        "claude-opus-5-6",
        "claude-sonnet-5-6",
        "claude-opus-5-5",
        "claude-sonnet-5-5",
      ]) {
        expect(await pick(store, loginId, tokenId, model), model).toBe(tokenId);
      }
    },
  );

  // The client fetches a served catalog for a token where its flags allow
  // it (the ones it kept in December 2026 name the token's organization as
  // their source): the token reaches the read, and that list is kept whole.
  it("lists the served catalog the client answers the account's own token", async () => {
    const { store, loginId, tokenId } = await computer(SIGNED_IN_ROWS);
    await store.served.refresh(loginId);
    await store.readAccount(tokenId);

    expect(await pick(store, loginId, tokenId, "claude-opus-4-8")).toBe(tokenId);
  });
});
