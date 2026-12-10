import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { CLAUDE_FOLDER_FILE, readOwnFolder } from "../claude/claudeAuth";
import { claudeLoginEmail } from "../claude/claudeQuota";
import { scanTokenFolder } from "../claude/claudeTokenFolder";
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

  constructor(private readonly host: Host) {}

  /**
   * A file that is gone drops only an account this adopted from it.
   * A matched account that already existed keeps its row; only the marker goes.
   * `terminalFolder` is the Claude Code folder a login would otherwise be read
   * from: each token account runs in an empty folder beside it, so that login
   * does not win over the file.
   */
  async adopt(tokenDir: string, terminalFolder: string): Promise<string[]> {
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
    );
  }

  /**
   * Adopts the files a scan already accepted, in that order.
   * A later file for an email already served is left unused and named in the result.
   */
  async adoptFiles(
    tokenDir: string,
    terminalFolder: string,
    files: { email: string; file: string }[],
  ): Promise<string[]> {
    this.tokenDir = tokenDir;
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
    const served: string[] = [];
    for (const file of files) {
      if (served.some((email) => sameTokenEmail(email, file.email))) {
        skipped.push(file.file);
        continue;
      }
      const hashId = setupTokenAccountId(file.email);
      const rows = this.host
        .accounts()
        .filter((account) => account.providerId === CLAUDE_PROVIDER_ID);
      const marked = rows.find((account) => this.markerMatches(account, file.email));
      const created = rows.find((account) => account.id === hashId);
      const identified = marked ?? (await this.byIdentity(rows, file.email, terminalFolder));
      // The file serves the account that is that email. A row added earlier
      // for the same email is not a second account beside that one.
      if (identified && created && identified.id !== created.id) {
        this.host.forget(created);
        changed = true;
      }
      const account = identified ?? created;
      const id = account?.id ?? hashId;
      if (taken.has(id)) {
        skipped.push(file.file);
        continue;
      }
      served.push(file.email);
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
      if (this.host.accounts().some((entry) => entry.id === id)) continue;
      changed = true;
      this.host.accounts().push({
        id,
        providerId: CLAUDE_PROVIDER_ID,
        kind: "subscription_oauth",
        label: setupTokenLabel(file.email),
        enabled: true,
        createdAt: this.host.now(),
      });
    }
    if (changed) this.host.save();
    return skipped;
  }

  /** The account already records this email's file. The display name is not read. */
  private markerMatches(account: AccountRecord, email: string): boolean {
    const marker = readSetupTokenMarker(this.host.storeDir(account.providerId, account.id));
    if (!marker) return false;
    return sameTokenEmail(marker.file.slice(0, -TOKEN_SUFFIX.length), email);
  }

  /**
   * The email the account's client reported, never its display name.
   * An own folder is read first. An account with none is still the Terminal
   * login, so the email is read from the Terminal folder adopt was given.
   */
  private async byIdentity(
    rows: readonly AccountRecord[],
    email: string,
    terminalFolder: string,
  ): Promise<AccountRecord | undefined> {
    for (const account of rows) {
      const dir = this.host.storeDir(account.providerId, account.id);
      const marker = readSetupTokenMarker(dir);
      if (marker && !sameTokenEmail(marker.file.slice(0, -TOKEN_SUFFIX.length), email)) continue;
      const folder = readOwnFolder(dir) ?? terminalFolder;
      const login = await claudeLoginEmail(folder, process.env);
      if (sameTokenEmail(login, email)) return account;
    }
    return undefined;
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

/**
 * Beside the terminal's Claude folder, never inside it: a login stored there
 * would win over the token file. Not `ownFolderFor`, which is the account's
 * signed-in folder.
 */
export function tokenConfigDir(terminalFolder: string, accountId: string): string {
  const name = accountId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24);
  return join(dirname(terminalFolder), `${OWN_FOLDER_PREFIX}token-${name}`);
}
