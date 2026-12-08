import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { CLAUDE_FOLDER_FILE, readOwnFolder } from "../claude/claudeAuth";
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
 * A file whose email matches an account already here, in any letter case,
 * serves that account. Any other file becomes a new account.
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
  async adopt(tokenDir: string, terminalFolder: string): Promise<void> {
    this.tokenDir = tokenDir;
    if (this.host.unread()) return;
    let changed = false;
    const scan = await scanTokenFolder(tokenDir);
    const files = scan.tokens.map((entry) => ({
      email: entry.account,
      file: basename(entry.file),
    }));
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
    for (const file of files) {
      const hashId = setupTokenAccountId(file.email);
      const rows = this.host
        .accounts()
        .filter((account) => account.providerId === CLAUDE_PROVIDER_ID);
      const labeled = rows.find(
        (account) =>
          account.id !== hashId &&
          !taken.has(account.id) &&
          sameTokenEmail(account.label, file.email),
      );
      const created = rows.find((account) => account.id === hashId);
      // The file serves the account whose email matches. A row added earlier
      // for the same file is not a second account beside that one.
      if (labeled && created) {
        this.host.forget(created);
        changed = true;
      }
      const account = labeled ?? created;
      const id = account?.id ?? hashId;
      if (taken.has(id)) continue;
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
        kind: "api_key",
        label: setupTokenLabel(file.email),
        enabled: true,
        createdAt: this.host.now(),
      });
    }
    if (changed) this.host.save();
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

  /** The empty Claude Code folder a token account runs in, or undefined for any other account. */
  configDir(accountId: string, terminalFolder: string): string | undefined {
    if (!this.has(accountId)) return undefined;
    return tokenConfigDir(terminalFolder, accountId);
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
