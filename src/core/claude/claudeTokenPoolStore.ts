import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { POOL_RESERVE_MAX } from "@shared/claudeTokenPool";
import * as m from "@shared/i18n/messages.generated";
import type { SecretConsumer } from "@shared/secrets";
import { z } from "zod";
import type { IntegrationKeys } from "../integrations/secrets";
import { cachedQuotaSource } from "../quota/quotaSource";
import { type QuotaSourceSettings, quotaSourceFromSettings } from "../quota/quotaSourceAdapters";
import type { SecretBroker } from "../secrets/brokers";
import { canonical, sha256 } from "../secrets/custody";
import { parseSetupToken, setupTokenConfigured } from "./claudeSetupToken";
import { claudeTokenFolderIsNamed } from "./claudeTokenFolder";
import {
  configureClaudeTokenPool,
  DEFAULT_RESERVE_PERCENT,
  type PoolNext,
  type PoolRule,
  poolLeftOn,
  poolNextOn,
  type TokenPool,
} from "./claudeTokenPool";

/**
 * The Claude token pool as an app setting (docs/claude-client.md, "The pool as
 * a setting"): the tokens a person added, in the order they gave them, the
 * rule that picks among them, where their allowance is read from and the
 * tokens held until a reset. The file holds no token's value: a token pasted
 * in is a hidden Secrets entry this module names by reference and reads only
 * through its broker, and a token the person keeps in a file of their own is
 * named by its path. This module is the file's one writer.
 */

export const CLAUDE_TOKEN_POOL_FILE = "claude-token-pool.json";

/** The broker that hands one kept token to the code that starts a client (docs/secrets.md, "App sign-ins"). */
export const CLAUDE_TOKEN_BROKER = "claude-setup-token";

const CONSUMER = "claude-token-pool" satisfies SecretConsumer;

const tokenSchema = z.union([
  z.strictObject({
    account: z.string().min(1),
    ref: z.string().min(1),
    /** The first eight hex digits of the value's digest, kept so Settings can tell tokens apart without reading one. */
    fingerprint: z
      .string()
      .regex(/^[0-9a-f]{8}$/)
      .optional(),
    paused: z.boolean().optional(),
  }),
  z.strictObject({
    account: z.string().min(1),
    file: z.string().min(1),
    paused: z.boolean().optional(),
  }),
]);

const savedSchema = z.strictObject({
  v: z.literal(1),
  rule: z.enum(["most-left", "order"]),
  reservePercent: z.number().int().min(0).max(POOL_RESERVE_MAX),
  source: z.enum(["none", "url", "file"]),
  allowance: z.string().optional(),
  allowPlainHttp: z.boolean(),
  tokens: z.array(tokenSchema),
  holds: z.record(z.string(), z.number()),
});
type Saved = z.infer<typeof savedSchema>;

const EMPTY: Saved = {
  v: 1,
  rule: "order",
  reservePercent: DEFAULT_RESERVE_PERCENT,
  source: "none",
  allowPlainHttp: false,
  tokens: [],
  holds: {},
};

/** What Settings shows: never a token's value, only where it is kept. */
export type ClaudeTokenPoolView = {
  rule: PoolRule;
  reservePercent: number;
  source: Saved["source"];
  allowance?: string;
  allowPlainHttp: boolean;
  tokens: {
    account: string;
    kept: "protected" | "file";
    file?: string;
    /** A pasted token's fingerprint; a token the person keeps in a file has none, its path says where it is. */
    fingerprint?: string;
    paused: boolean;
    heldUntil?: number;
  }[];
};

export type ClaudeTokenPoolDescription = ClaudeTokenPoolView & {
  /** A run's settings file named where tokens come from, so the saved pool is not what a turn uses. */
  overridden: boolean;
  next?: PoolNext;
  /** The share left by account, whole percent, where the allowance source read one. */
  left: Record<string, number>;
};

export type ClaudeTokenPoolSettings = Pick<
  ClaudeTokenPoolView,
  "rule" | "reservePercent" | "source" | "allowance" | "allowPlainHttp"
>;

export type TokenPoolProblem =
  | "missing"
  | "reserve"
  | "allowance"
  | "account"
  | "twice"
  | "token"
  | "file"
  | "secrets-locked";

export type ClaudeTokenPoolStore = {
  view(): ClaudeTokenPoolView;
  /** Changes the rule, reserve and allowance source; the tokens stay. */
  save(
    settings: ClaudeTokenPoolSettings,
  ): { saved: true } | { saved: false; problem: TokenPoolProblem };
  /** Adds a token, pasted (`value`, kept in protected storage) or in the person's own `file`. */
  add(input: {
    account: string;
    value?: string;
    file?: string;
  }): Promise<{ saved: true } | { saved: false; problem: TokenPoolProblem }>;
  remove(account: string): Promise<void>;
  /** A paused token stays in the pool and is never picked until it is resumed. */
  pause(account: string, paused: boolean): void;
  /** Puts a token at a place in the order, 0 first; a place past the end is the last. */
  move(account: string, to: number): void;
  /** Gives a token another name, its hold and its place kept. */
  rename(
    account: string,
    name: string,
  ): { saved: true } | { saved: false; problem: TokenPoolProblem };
  /** Keeps a new value under a token's name, the old value forgotten. */
  replace(input: {
    account: string;
    value: string;
  }): Promise<{ saved: true } | { saved: false; problem: TokenPoolProblem }>;
  /** The view with the account the next turn runs on, and why, and each token's share left. */
  describe(): Promise<ClaudeTokenPoolDescription>;
  /** Names the saved pool to the launch, unless a run's settings file already named where tokens come from. */
  apply(): void;
};

export type ClaudeTokenPoolStoreDeps = {
  /** `userData/claude-token-pool.json`, 0600. */
  file: string;
  keys: IntegrationKeys;
  now?: () => number;
};

export function claudeTokenPoolStore(deps: ClaudeTokenPoolStoreDeps): ClaudeTokenPoolStore {
  const loaded = read(deps.file);
  let saved = loaded.saved;
  /** A file this build could not read whole names nothing for certain, so no sweep forgets by it. */
  const unreadable = loaded.unreadable;
  /** Whether this store, not a run's settings file, set the pool the launch uses. */
  let applied = false;

  deps.keys.registerBroker(
    tokenBroker(
      () => saved,
      () => (unreadable ? undefined : refsOf(saved)),
    ),
  );

  const write = (next: Saved): void => {
    writeFile(deps.file, next);
    saved = next;
  };

  const readSecret = async (account: string): Promise<string | undefined> => {
    const used = await deps.keys.use({
      id: randomUUID(),
      reason: m.settingsClaudeTokenUseReason({ account }),
      broker: CLAUDE_TOKEN_BROKER,
      input: { account },
    });
    return used.state === "completed" && typeof used.result === "string" ? used.result : undefined;
  };

  /** The one cached allowance source, rebuilt only when the saved source changes, so a view or a change never reads the place again for nothing. */
  let kept: { key: string; source: ReturnType<typeof cachedQuotaSource> | undefined } | undefined;
  const sourceOf = (from: Saved): ReturnType<typeof cachedQuotaSource> | undefined => {
    const key = JSON.stringify([from.source, from.allowance, from.allowPlainHttp]);
    if (kept?.key === key) return kept.source;
    const place = allowanceOf(from);
    kept = { key, source: place ? cachedQuotaSource(quotaSourceFromSettings(place)) : undefined };
    return kept.source;
  };

  const poolOf = (): TokenPool | undefined => {
    if (saved.tokens.length === 0) return undefined;
    const quota = sourceOf(saved);
    return {
      tokens: saved.tokens.map((token) =>
        "file" in token
          ? { account: token.account, file: token.file, paused: token.paused === true }
          : { account: token.account, ref: token.ref, paused: token.paused === true },
      ),
      rule: saved.rule,
      reservePercent: saved.reservePercent,
      secret: readSecret,
      ...(quota ? { quota } : {}),
      holds: {
        read: () => saved.holds,
        write: (holds) => write({ ...saved, holds: { ...holds } }),
      },
    };
  };

  const apply = (): void => {
    // A run's settings file names where tokens come from (a program, a pool or
    // a folder) and wins for its run.
    if (!applied && (setupTokenConfigured() || claudeTokenFolderIsNamed())) return;
    const pool = poolOf();
    configureClaudeTokenPool(pool, "saved");
    applied = pool !== undefined;
  };

  return {
    view: () => viewOf(saved, deps.now?.() ?? Date.now()),
    async describe() {
      const now = deps.now?.() ?? Date.now();
      const pool = poolOf();
      return {
        ...viewOf(saved, now),
        overridden: pool !== undefined && !applied,
        ...(pool && applied ? await describeNext(pool, now, saved) : {}),
        left: pool ? await poolLeftOn(pool) : {},
      };
    },
    apply,
    save(settings) {
      if (
        !Number.isInteger(settings.reservePercent) ||
        settings.reservePercent < 0 ||
        settings.reservePercent > POOL_RESERVE_MAX
      )
        return { saved: false, problem: "reserve" };
      const next: Saved = {
        ...saved,
        rule: settings.rule,
        reservePercent: settings.reservePercent,
        source: settings.source,
        allowPlainHttp: settings.source === "url" && settings.allowPlainHttp,
        ...(settings.source === "none" || !settings.allowance
          ? {}
          : { allowance: settings.allowance }),
      };
      if (settings.source === "none" || !settings.allowance) delete next.allowance;
      if (settings.source !== "none" && !allowanceOf(next))
        return { saved: false, problem: "allowance" };
      write(next);
      apply();
      return { saved: true };
    },
    async add(input) {
      const account = input.account.trim();
      if (!account) return { saved: false, problem: "account" };
      if (saved.tokens.some((token) => token.account === account))
        return { saved: false, problem: "twice" };
      let entry: Saved["tokens"][number];
      if (input.file !== undefined) {
        if (!input.file.startsWith("/")) return { saved: false, problem: "file" };
        entry = { account, file: input.file };
      } else {
        const value = parseSetupToken(input.value ?? "");
        if (!value) return { saved: false, problem: "token" };
        if (!deps.keys.shown()) return { saved: false, problem: "secrets-locked" };
        const ref = await deps.keys.keepHidden({
          label: m.settingsClaudeTokenSecretLabel({ account }),
          value: Buffer.from(value, "utf8"),
          consumer: CONSUMER,
        });
        if (!ref) return { saved: false, problem: "secrets-locked" };
        entry = { account, ref, fingerprint: fingerprintOf(value) };
      }
      try {
        write({ ...saved, tokens: [...saved.tokens, entry] });
      } catch (caught) {
        if ("ref" in entry) await deps.keys.forgetHidden(entry.ref).catch(() => false);
        throw caught;
      }
      apply();
      return { saved: true };
    },
    pause(account, paused) {
      if (!saved.tokens.some((token) => token.account === account)) return;
      write({
        ...saved,
        tokens: saved.tokens.map((token) => {
          if (token.account !== account) return token;
          const { paused: _before, ...rest } = token;
          return paused ? { ...rest, paused: true } : rest;
        }),
      });
      apply();
    },
    move(account, to) {
      const from = saved.tokens.findIndex((token) => token.account === account);
      if (from < 0) return;
      const tokens = [...saved.tokens];
      const [mine] = tokens.splice(from, 1);
      if (!mine) return;
      tokens.splice(Math.max(0, Math.min(to, tokens.length)), 0, mine);
      if (tokens.every((token, index) => token === saved.tokens[index])) return;
      write({ ...saved, tokens });
      apply();
    },
    rename(account, name) {
      const next = name.trim();
      if (!saved.tokens.some((token) => token.account === account))
        return { saved: false, problem: "missing" };
      if (!next) return { saved: false, problem: "account" };
      if (next === account) return { saved: true };
      if (saved.tokens.some((token) => token.account === next))
        return { saved: false, problem: "twice" };
      const { [account]: until, ...others } = saved.holds;
      write({
        ...saved,
        tokens: saved.tokens.map((token) =>
          token.account === account ? { ...token, account: next } : token,
        ),
        holds: until === undefined ? others : { ...others, [next]: until },
      });
      apply();
      return { saved: true };
    },
    async replace(input) {
      const old = saved.tokens.find((token) => token.account === input.account);
      if (!old) return { saved: false, problem: "missing" };
      const value = parseSetupToken(input.value);
      if (!value) return { saved: false, problem: "token" };
      if (!deps.keys.shown()) return { saved: false, problem: "secrets-locked" };
      const ref = await deps.keys.keepHidden({
        label: m.settingsClaudeTokenSecretLabel({ account: old.account }),
        value: Buffer.from(value, "utf8"),
        consumer: CONSUMER,
      });
      if (!ref) return { saved: false, problem: "secrets-locked" };
      const { paused } = old;
      const { [input.account]: _lifted, ...holds } = saved.holds;
      const entry: Saved["tokens"][number] = {
        account: old.account,
        ref,
        fingerprint: fingerprintOf(value),
        ...(paused ? { paused } : {}),
      };
      try {
        write({
          ...saved,
          tokens: saved.tokens.map((token) => (token === old ? entry : token)),
          holds,
        });
      } catch (caught) {
        await deps.keys.forgetHidden(ref).catch(() => false);
        throw caught;
      }
      apply();
      if ("ref" in old) await deps.keys.forgetHidden(old.ref).catch(() => false);
      return { saved: true };
    },
    async remove(account) {
      const gone = saved.tokens.find((token) => token.account === account);
      if (!gone) return;
      const { [account]: _lifted, ...holds } = saved.holds;
      write({ ...saved, tokens: saved.tokens.filter((token) => token !== gone), holds });
      apply();
      if ("ref" in gone) await deps.keys.forgetHidden(gone.ref).catch(() => false);
    },
  };
}

/** Opens the saved pool in the app's data folder and names it to the launch. */
export function keepClaudeTokenPool(userData: string, keys: IntegrationKeys): ClaudeTokenPoolStore {
  const store = claudeTokenPoolStore({ file: join(userData, CLAUDE_TOKEN_POOL_FILE), keys });
  store.apply();
  return store;
}

async function describeNext(
  pool: TokenPool,
  now: number,
  saved: Saved,
): Promise<{ next?: PoolNext; blocked?: "paused" | "unreadable" }> {
  const next = await poolNextOn(pool, now);
  if (next) return { next };
  return {
    blocked: saved.tokens.every((token) => token.paused === true) ? "paused" : "unreadable",
  };
}

/** Eight hex digits that tell one token from another and say nothing of its text. */
function fingerprintOf(value: string): string {
  return sha256(`claude-token-pool\0${value}`).slice(0, 8);
}

function refsOf(saved: Saved): string[] {
  return saved.tokens.flatMap((token) => ("ref" in token ? [token.ref] : []));
}

function allowanceOf(saved: Saved): QuotaSourceSettings | undefined {
  if (saved.source === "none" || !saved.allowance) return undefined;
  const place: QuotaSourceSettings =
    saved.source === "file"
      ? { file: saved.allowance }
      : { url: saved.allowance, ...(saved.allowPlainHttp ? { allowInsecureTransport: true } : {}) };
  try {
    quotaSourceFromSettings(place);
    return place;
  } catch {
    // A source this build cannot use reads as none: the tokens are unmetered, never held up.
    return undefined;
  }
}

function viewOf(saved: Saved, now: number): ClaudeTokenPoolView {
  return {
    rule: saved.rule,
    reservePercent: saved.reservePercent,
    source: saved.source,
    ...(saved.allowance ? { allowance: saved.allowance } : {}),
    allowPlainHttp: saved.allowPlainHttp,
    tokens: saved.tokens.map((token) => {
      const until = saved.holds[token.account];
      return {
        account: token.account,
        kept: "file" in token ? "file" : "protected",
        ...("file" in token ? { file: token.file } : {}),
        ...("fingerprint" in token && token.fingerprint ? { fingerprint: token.fingerprint } : {}),
        paused: token.paused === true,
        ...(until !== undefined && until > now ? { heldUntil: until } : {}),
      };
    }),
  };
}

function read(file: string): { saved: Saved; unreadable: boolean } {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (caught) {
    return { saved: EMPTY, unreadable: (caught as NodeJS.ErrnoException).code !== "ENOENT" };
  }
  try {
    return { saved: savedSchema.parse(JSON.parse(text)), unreadable: false };
  } catch {
    return { saved: EMPTY, unreadable: true };
  }
}

function writeFile(file: string, value: Saved): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, file);
}

/**
 * One kept token, handed to the app and no one else. The result is the token's
 * text, which `use` returns only to the code that asked (docs/secrets.md,
 * "App sign-ins"); this module hands it on to the client's environment and
 * to nothing that logs.
 */
function tokenBroker(
  current: () => Saved,
  named: () => readonly string[] | undefined,
): SecretBroker {
  return {
    id: CLAUDE_TOKEN_BROKER,
    signIn: true,
    keeps: { consumer: CONSUMER, named },
    async prepare(input) {
      const account =
        input && typeof input === "object" && !Array.isArray(input) ? input.account : undefined;
      if (typeof account !== "string") return undefined;
      const entry = current().tokens.find((token) => token.account === account);
      if (!entry || !("ref" in entry)) return undefined;
      return {
        facts: {
          broker: CLAUDE_TOKEN_BROKER,
          label: m.settingsClaudeTokenSecretLabel({ account }),
          // i18n-exempt: the vendor's product name, the same in every language.
          destination: "Claude",
          operation: m.settingsClaudeTokenUseOperation({ account }),
          inputDigest: sha256(canonical({ account })),
          read: true,
          result: m.settingsClaudeTokenUseResult(),
          secrets: { token: entry.ref },
        },
        async run(values) {
          const value = values.token?.toString("utf8");
          // i18n-exempt: never shown; the broker turns a failed run into its own outcome.
          if (!value) throw new Error("Credential unavailable.");
          return value;
        },
      };
    },
  };
}
