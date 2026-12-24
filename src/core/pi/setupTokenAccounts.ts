import { existsSync, mkdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { CLAUDE_FOLDER_FILE, readOwnFolder } from "../claude/claudeAuth";
import { claudeLoginIdentity } from "../claude/claudeQuota";
import { setupTokenDigest } from "../claude/claudeSetupToken";
import { scanTokenFolder } from "../claude/claudeTokenFolder";
import type { LoginRead } from "../claude/claudeTokenLoginRead";
import { OWN_FOLDER_PREFIX } from "../claude/claudeTranscript";
import {
  readAccountSetupToken,
  readSetupTokenMarker,
  SETUP_TOKEN_FILE,
  SetupTokenMissing,
  sameTokenEmail,
  setupTokenAccountId,
  setupTokenLabel,
  TOKEN_SUFFIX,
} from "../claude/setupTokens";
import {
  type KnownLogin,
  loginDisplay,
  nameContradictsLogin,
  sameLogin,
  type TokenLogin,
  TokenLoginBook,
  withKnownEmail,
} from "../claude/tokenLogin";
import type { AccountRecord } from "./accountRecord";

type Host = {
  /** The registry's own rows, which adoption adds to and edits in place. */
  accounts: () => AccountRecord[];
  live: () => AccountRecord[];
  storeDir: (providerId: string, accountId: string) => string;
  forget: (account: AccountRecord) => void;
  save: () => void;
  /** The registry file was there but not read; writing it would erase what it held. */
  unread: () => boolean;
  now: () => number;
};

type LoginReader = (
  token: string,
  configDir: string,
  options: { fileChangedAt?: number; start: boolean },
) => Promise<LoginRead>;

/** What a token file stands for in the folder view and on its row. */
export type TokenFileState = {
  /** The row serving this file; absent while the file is unused. */
  accountId?: string;
  name: string;
  login?: TokenLogin;
  /** The login was learned from one short turn. */
  viaTurn: boolean;
  /** The name holds an email that is not the login's. */
  warning: boolean;
  /** Another file already serves this file's login, so this one is left unused. */
  unused: boolean;
  paused: boolean;
};

/** One minute after the first unanswered check, doubling to 15 minutes, so a refused token costs one check per 15 minutes. */
function missRetryMs(misses: number): number {
  return Math.min(2 ** (misses - 1), 15) * 60_000;
}

/**
 * Claude accounts a computer adopts from the setup-token files already in its
 * own folder, with no sign-in. An account's store holds only the file's name.
 * A file serves the account whose own client reported that email, or the
 * account this already created from that email. An account with no folder
 * of its own is still the Terminal login, so that email is read there.
 * A display name is not a match: renaming an account must not add a second
 * one, and naming an account after an email must not take that email's file.
 * A second file for an email already served is left in the folder and named
 * in the result.
 */
export class SetupTokenAccounts {
  private tokenDir: string | undefined;
  private reader: LoginReader | undefined;
  private pauseNew = false;
  private loginsFile: string | undefined;
  private terminalFolder: string | undefined;
  private states = new Map<string, TokenFileState>();
  /** Adoptions run one at a time: two overlapping would read the same unread file twice. */
  private adopting: Promise<unknown> = Promise.resolve();
  private queued = 0;
  /** Unanswered login checks by token fingerprint, so a start waits longer after each miss. Kept only until the app restarts. */
  private misses = new Map<string, { at: number; count: number }>();

  constructor(private readonly host: Host) {}

  /**
   * Turns on reading each file's login and the first-use rule. A computer with
   * no token folder never calls it; `createOwnAccounts` calls it for every
   * computer that has one, so both sides apply the same rule.
   */
  configure(input: {
    read: LoginReader;
    pauseNew: boolean;
    /** Where the logins read so far are kept, by token fingerprint. */
    loginsFile: string;
  }): void {
    this.reader = input.read;
    this.loginsFile = input.loginsFile;
    this.pauseNew = input.pauseNew;
  }

  private get logins(): { book: TokenLoginBook; read: LoginReader } | undefined {
    if (!this.reader || !this.loginsFile) return undefined;
    this.book ??= new TokenLoginBook(this.loginsFile);
    return { book: this.book, read: this.reader };
  }
  private book: TokenLoginBook | undefined;

  /**
   * A file that is gone drops only an account this adopted from it.
   * A matched account that already existed keeps its row; only the marker goes.
   * `terminalFolder` is the Claude Code folder a login would otherwise be read
   * from: each token account runs in an empty folder beside it, so that login
   * does not win over the file.
   *
   * `start: false` starts no client, so it never waits on the network: a file
   * whose login only a client start can read keeps the row it already has, and
   * one with no row gets none until an adoption that may start the client.
   */
  async adopt(
    tokenDir: string,
    terminalFolder: string,
    { start = true }: { start?: boolean } = {},
  ): Promise<string[]> {
    const scan = await scanTokenFolder(tokenDir);
    // Adopting on every tick must not turn one failed read into the removal of every file-made account.
    if (scan.unreadable) return [];
    return this.adoptFiles(
      tokenDir,
      terminalFolder,
      scan.tokens.map((entry) => ({
        email: entry.account,
        file: basename(entry.file),
      })),
      start,
    );
  }

  /**
   * Adopts the files a scan already accepted, in that order.
   * A later file for a login (or, unread, an email) already served is left unused and named in the result.
   */
  adoptFiles(
    tokenDir: string,
    terminalFolder: string,
    files: { email: string; file: string }[],
    start = true,
  ): Promise<string[]> {
    this.queued += 1;
    const run = this.adopting.then(() => this.adoptNow(tokenDir, terminalFolder, files, start));
    this.adopting = run
      .catch(() => undefined)
      .finally(() => {
        this.queued -= 1;
      });
    return run;
  }

  /**
   * An adoption is running or waiting. A periodic tick skips its own while one
   * is, since an unread file's reads can outlast the tick and would stack.
   */
  busy(): boolean {
    return this.queued > 0;
  }

  private async adoptNow(
    tokenDir: string,
    terminalFolder: string,
    files: { email: string; file: string }[],
    start: boolean,
  ): Promise<string[]> {
    this.tokenDir = tokenDir;
    this.terminalFolder = terminalFolder;
    if (this.host.unread()) return [];
    const skipped: string[] = [];
    let changed = false;
    const wanted = new Set(files.map((file) => file.file));
    for (const account of [...this.host.accounts()]) {
      if (account.providerId !== CLAUDE_PROVIDER_ID) continue;
      const marker = readSetupTokenMarker(this.host.storeDir(account.providerId, account.id));
      if (!marker || wanted.has(marker.file)) continue;
      const email = marker.file.slice(0, -TOKEN_SUFFIX.length);
      if (account.id === setupTokenAccountId(email)) {
        this.host.forget(account);
        changed = true;
      } else {
        this.clearMarker(account, marker.loginFolder);
      }
    }
    const taken = new Set<string>();
    const served: { name: string; login: TokenLogin | undefined }[] = [];
    // Built beside the shown states and swapped in at the end, so rows keep
    // their name and login while the reads below run.
    const states = new Map<string, TokenFileState>();
    // Every unread file is read at once, so adopting waits for one read at most.
    const read = await Promise.all(
      files.map(async (file) => {
        const token = tokenOf(tokenDir, file.file);
        if (!token) return {};
        const login = await this.loginOf(
          token,
          tokenConfigDir(terminalFolder, setupTokenAccountId(file.email)),
          { file: join(tokenDir, file.file), start },
        );
        return { login, waits: !start && !login && this.needsClient(token) };
      }),
    );
    for (const [index, file] of files.entries()) {
      const hashId = setupTokenAccountId(file.email);
      const { login, waits } = read[index] ?? {};
      const duplicate = served.find(
        (entry) =>
          sameTokenEmail(entry.name, file.email) ||
          (login !== undefined &&
            entry.login !== undefined &&
            sameLogin(entry.login, login) === true),
      );
      if (duplicate) {
        skipped.push(file.file);
        states.set(file.file, this.stateOf(file.email, login, undefined, true));
        continue;
      }
      const rows = this.host
        .accounts()
        .filter((account) => account.providerId === CLAUDE_PROVIDER_ID);
      const created = rows.find((account) => account.id === hashId);
      let marked = rows.find((account) => this.markerMatches(account, file.email));
      if (waits && !marked && !created) continue;
      // A file joined to a signed-in account (by its name, or while its login
      // was unread) is its own row once its login is another account's.
      if (marked && marked.id !== hashId && login) {
        const dir = this.host.storeDir(marked.providerId, marked.id);
        const loginFolder = readSetupTokenMarker(dir)?.loginFolder;
        const identity = await claudeLoginIdentity(loginFolder ?? terminalFolder, process.env);
        if (sameLogin(login, knownOf(identity)) === false) {
          this.clearMarker(marked, loginFolder);
          marked = undefined;
        }
      }
      const identified = marked ?? (await this.byLogin(rows, file.email, login, terminalFolder));
      // The file serves the account that is that login. A row added earlier
      // for the same file name is not a second account beside that one.
      if (identified && created && identified.id !== created.id) {
        this.host.forget(created);
        changed = true;
      }
      const account = identified ?? created;
      const id = account?.id ?? hashId;
      if (taken.has(id)) {
        skipped.push(file.file);
        states.set(file.file, this.stateOf(file.email, login, undefined, true));
        continue;
      }
      served.push({ name: file.email, login });
      taken.add(id);
      const dir = this.host.storeDir(CLAUDE_PROVIDER_ID, id);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const folder = tokenConfigDir(terminalFolder, id);
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const existing = readSetupTokenMarker(dir);
      const recorded = readOwnFolder(dir);
      // A later adopt must keep the login folder the first one set aside.
      const loginFolder =
        existing?.loginFolder ??
        (recorded !== undefined && recorded !== folder ? recorded : undefined);
      writeFileSync(
        join(dir, SETUP_TOKEN_FILE),
        `${JSON.stringify({ file: file.file, ...(loginFolder ? { loginFolder } : {}) })}\n`,
        { mode: 0o600 },
      );
      writeFileSync(
        join(dir, CLAUDE_FOLDER_FILE),
        `${JSON.stringify({ version: 1, configDir: folder })}\n`,
        { mode: 0o600 },
      );
      const row = this.host.accounts().find((entry) => entry.id === id);
      if (!row) {
        changed = true;
        this.host.accounts().push({
          id,
          providerId: CLAUDE_PROVIDER_ID,
          kind: "subscription_oauth",
          label: setupTokenLabel(file.email),
          // The captain's first-use answer: a new file waits, paused, until they
          // resume it after its login shows. Existing rows keep their state.
          enabled: !this.pauseNew,
          createdAt: this.host.now(),
        });
      }
      states.set(file.file, this.stateOf(file.email, login, id, false));
    }
    this.states = states;
    if (changed) this.host.save();
    return skipped;
  }

  /** The account already records this file. The display name is not read. */
  private markerMatches(account: AccountRecord, name: string): boolean {
    const marker = readSetupTokenMarker(this.host.storeDir(account.providerId, account.id));
    if (!marker) return false;
    return sameTokenEmail(marker.file.slice(0, -TOKEN_SUFFIX.length), name);
  }

  /**
   * The login the file's token signs in as: the one kept for its fingerprint,
   * else one the client is asked for, once. A token already checked with no
   * login is read from its folder only. A reader that fails leaves it unread.
   */
  private async loginOf(
    token: string,
    configDir: string,
    source: { file: string; start: boolean },
  ): Promise<TokenLogin | undefined> {
    const logins = this.logins;
    if (!logins) return undefined;
    const known = () => this.knownLogins(this.terminalFolder);
    const kept = logins.book.get(token);
    if (kept) return withKnownEmail(kept, await known());
    // The client starts in this folder, so it must exist before the first read.
    mkdirSync(configDir, { recursive: true, mode: 0o700 });
    const checked = logins.book.checkedWithoutLogin(token);
    const digest = setupTokenDigest(token);
    const missed = this.misses.get(digest);
    const waiting = missed !== undefined && this.host.now() - missed.at < missRetryMs(missed.count);
    const start = source.start && !checked && !waiting;
    let read: LoginRead;
    try {
      read = await logins.read(token, configDir, {
        fileChangedAt: statSync(source.file).mtimeMs,
        start,
      });
    } catch {
      return undefined;
    }
    if (start) {
      if (read.login || read.ran) this.misses.delete(digest);
      else this.misses.set(digest, { at: this.host.now(), count: (missed?.count ?? 0) + 1 });
    }
    const login = read.login ? withKnownEmail(read.login, await known()) : undefined;
    if (login || (read.ran && !checked)) {
      try {
        logins.book.put(token, login, this.host.now());
      } catch {
        // The record is only a saving: the next start reads the login again.
      }
    }
    return login;
  }

  /** Whether only a client start can say this token's login: none is kept, and Claude never answered a check of it. */
  private needsClient(token: string): boolean {
    const book = this.logins?.book;
    return book !== undefined && !book.get(token) && !book.checkedWithoutLogin(token);
  }

  /** Who each signed-in account and each token account already read is. */
  private async knownLogins(terminalFolder?: string): Promise<KnownLogin[]> {
    const known: KnownLogin[] = [];
    const folders = new Set<string>();
    if (terminalFolder) folders.add(terminalFolder);
    for (const account of this.host.accounts()) {
      if (account.providerId !== CLAUDE_PROVIDER_ID) continue;
      const own = readOwnFolder(this.host.storeDir(account.providerId, account.id));
      if (own) folders.add(own);
    }
    for (const folder of folders) {
      const identity = await claudeLoginIdentity(folder, process.env);
      if (!identity) continue;
      known.push(knownOf(identity));
    }
    return known;
  }

  /**
   * The signed-in account this file's token is. When the login is read, only
   * an account with that login (account and organization) is it, whatever the
   * file is named; one with a different login never is. With no login read,
   * the email in the file's name is the match, as before logins were read.
   * An account with no folder of its own is still the Terminal login, so
   * that is read from the Terminal folder adopt was given.
   */
  private async byLogin(
    rows: readonly AccountRecord[],
    name: string,
    login: TokenLogin | undefined,
    terminalFolder: string,
  ): Promise<AccountRecord | undefined> {
    for (const account of rows) {
      const dir = this.host.storeDir(account.providerId, account.id);
      const marker = readSetupTokenMarker(dir);
      if (marker && !sameTokenEmail(marker.file.slice(0, -TOKEN_SUFFIX.length), name)) continue;
      const folder = readOwnFolder(dir) ?? terminalFolder;
      const identity = await claudeLoginIdentity(folder, process.env);
      if (login) {
        if (sameLogin(login, knownOf(identity)) === true) return account;
        continue;
      }
      if (sameTokenEmail(identity?.label, name)) return account;
    }
    return undefined;
  }

  private stateOf(
    name: string,
    login: TokenLogin | undefined,
    accountId: string | undefined,
    unused: boolean,
  ): TokenFileState {
    const row = this.host.accounts().find((entry) => entry.id === accountId);
    const label = row?.label ?? setupTokenLabel(name);
    return {
      ...(accountId ? { accountId } : {}),
      name: label,
      ...(login ? { login } : {}),
      viaTurn: login?.source === "turn",
      warning: nameContradictsLogin(label, login?.email),
      unused,
      paused: row ? !row.enabled : false,
    };
  }

  /** What the folder view says of a file: its row's current name and the login read. */
  fileState(file: string): TokenFileState | undefined {
    const state = this.states.get(file);
    if (!state) return undefined;
    const row = this.host.accounts().find((entry) => entry.id === state.accountId);
    if (!row) return state;
    return {
      ...state,
      name: row.label,
      warning: nameContradictsLogin(row.label, state.login?.email),
      paused: !row.enabled,
    };
  }

  /** What a folder view says of a file, in words. */
  fileFacts(file: string):
    | {
        name: string;
        login?: string;
        viaTurn: boolean;
        warning: boolean;
        unused: boolean;
        paused: boolean;
      }
    | undefined {
    const state = this.fileState(file);
    if (!state) return undefined;
    const login = tokenLoginText(state);
    return {
      name: state.name,
      ...(login ? { login } : {}),
      viaTurn: state.viaTurn,
      warning: state.warning,
      unused: state.unused,
      paused: state.paused,
    };
  }

  /** What an account row says of its token file: that it is one, and the login it shows. */
  rowFacts(accountId: string): { setupToken?: true; tokenLogin?: TokenLoginView } {
    if (!this.has(accountId)) return {};
    return { setupToken: true, ...tokenLoginView(this.rowLogin(accountId)) };
  }

  /** The login line and warning for an account's row, from the fingerprint kept for its file. */
  rowLogin(accountId: string): TokenFileState | undefined {
    const marker = readSetupTokenMarker(this.host.storeDir(CLAUDE_PROVIDER_ID, accountId));
    return marker ? this.fileState(marker.file) : undefined;
  }

  /** The token a session for this account hands the client; undefined for any other account. */
  token(accountId: string): string | undefined {
    const account = this.host.live().find((entry) => entry.id === accountId);
    if (!account) return undefined;
    const marker = readSetupTokenMarker(this.host.storeDir(account.providerId, accountId));
    if (!marker) return undefined;
    if (!this.tokenDir) throw new SetupTokenMissing();
    return readAccountSetupToken(this.tokenDir, marker.file);
  }

  has(accountId: string): boolean {
    const account = this.host.live().find((entry) => entry.id === accountId);
    if (!account) return false;
    return readSetupTokenMarker(this.host.storeDir(account.providerId, accountId)) !== undefined;
  }

  /** Callers read the set-aside login here, so they do not rebuild the store path. */
  loginFolder(accountId: string): string | undefined {
    const account = this.host.live().find((entry) => entry.id === accountId);
    if (!account) return undefined;
    return readSetupTokenMarker(this.host.storeDir(account.providerId, account.id))?.loginFolder;
  }

  /**
   * Disconnect keeps the person's file and stops adopting it: the folder scan
   * matches only `<account>.token`, so a `.bak` copy is passed over and the
   * account does not come back at the next start. A `.bak` already there is
   * another Disconnect's, so the copy takes the next free number instead of
   * replacing it.
   */
  releaseFile(accountId: string): void {
    const account = this.host.accounts().find((entry) => entry.id === accountId);
    if (!account || !this.tokenDir) return;
    const marker = readSetupTokenMarker(this.host.storeDir(account.providerId, account.id));
    if (!marker) return;
    const file = join(this.tokenDir, marker.file);
    for (let copy = 1; copy <= 100; copy += 1) {
      const aside = `${file}${copy === 1 ? "" : `.${copy}`}.bak`;
      if (existsSync(aside)) continue;
      try {
        renameSync(file, aside);
      } catch {
        // The file is gone or its folder is not writable: nothing to set aside.
      }
      return;
    }
  }

  private clearMarker(account: AccountRecord, loginFolder: string | undefined): void {
    const dir = this.host.storeDir(account.providerId, account.id);
    try {
      unlinkSync(join(dir, SETUP_TOKEN_FILE));
    } catch {
      // Already gone: the account simply has no token file.
    }
    const folderFile = join(dir, CLAUDE_FOLDER_FILE);
    if (loginFolder) {
      writeFileSync(folderFile, `${JSON.stringify({ version: 1, configDir: loginFolder })}\n`, {
        mode: 0o600,
      });
      return;
    }
    if (existsSync(folderFile)) {
      try {
        unlinkSync(folderFile);
      } catch {
        // The login folder record is already gone.
      }
    }
  }
}

/** The login in words: its email, else "Claude account" and eight digits of its id. */
export function tokenLoginText(state: TokenFileState | undefined): string | undefined {
  return state?.login ? loginDisplay(state.login, m.accountsTokenLoginAccount()) : undefined;
}

/** What an account row carries of its token's login; nothing for a row with no token file. */
type TokenLoginView = { login?: string; viaTurn?: boolean; warning?: boolean };

function tokenLoginView(state: TokenFileState | undefined): { tokenLogin?: TokenLoginView } {
  if (!state) return {};
  const login = tokenLoginText(state);
  return {
    tokenLogin: {
      ...(login ? { login } : {}),
      ...(state.viaTurn ? { viaTurn: true } : {}),
      ...(state.warning ? { warning: true } : {}),
    },
  };
}

function knownOf(
  identity: { label?: string; accountUuid?: string; organizationUuid?: string } | undefined,
): KnownLogin {
  return {
    ...(identity?.label ? { email: identity.label } : {}),
    ...(identity?.accountUuid ? { account: identity.accountUuid } : {}),
    ...(identity?.organizationUuid ? { organization: identity.organizationUuid } : {}),
  };
}

function tokenOf(tokenDir: string, file: string): string | undefined {
  try {
    return readAccountSetupToken(tokenDir, file);
  } catch {
    return undefined;
  }
}

/**
 * Beside the terminal's Claude folder, never inside it: a login stored there
 * would win over the token file. Not `ownFolderFor`, which is the account's
 * signed-in folder.
 */
export function tokenConfigDir(terminalFolder: string, accountId: string): string {
  const name = accountId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24);
  return join(dirname(terminalFolder), `${OWN_FOLDER_PREFIX}token-${name}`);
}
