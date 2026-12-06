import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import {
  listSetupTokenFiles,
  readSetupToken,
  readSetupTokenMarker,
  SETUP_TOKEN_FILE,
  setupTokenAccountId,
  setupTokenLabel,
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
 */
export class SetupTokenAccounts {
  private tokenDir: string | undefined;

  constructor(private readonly host: Host) {}

  /** A file that is gone drops only the account this adopted from it. */
  adopt(tokenDir: string): void {
    this.tokenDir = tokenDir;
    if (this.host.unread()) return;
    let changed = false;
    const files = listSetupTokenFiles(tokenDir);
    const wanted = new Set(files.map((file) => file.file));
    for (const account of [...this.host.accounts()]) {
      if (account.providerId !== CLAUDE_PROVIDER_ID) continue;
      const marker = readSetupTokenMarker(this.host.storeDir(account.providerId, account.id));
      if (!marker || wanted.has(marker.file)) continue;
      this.host.forget(account);
      changed = true;
    }
    for (const file of files) {
      const id = setupTokenAccountId(file.email);
      const dir = this.host.storeDir(CLAUDE_PROVIDER_ID, id);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileSync(join(dir, SETUP_TOKEN_FILE), `${JSON.stringify({ file: file.file })}\n`, {
        mode: 0o600,
      });
      const label = setupTokenLabel(file.email);
      const existing = this.host.accounts().find((account) => account.id === id);
      if (existing) {
        if (existing.label !== label || !existing.enabled) changed = true;
        existing.label = label;
        existing.enabled = true;
        continue;
      }
      changed = true;
      this.host.accounts().push({
        id,
        providerId: CLAUDE_PROVIDER_ID,
        kind: "api_key",
        label,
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
    if (!this.tokenDir) throw new Error(m.accountsSetupTokenMissing());
    return readSetupToken(this.tokenDir, marker.file);
  }

  has(accountId: string): boolean {
    const account = this.host.live().find((entry) => entry.id === accountId);
    if (!account) return false;
    return readSetupTokenMarker(this.host.storeDir(account.providerId, accountId)) !== undefined;
  }

  accounts(): { id: string; label: string }[] {
    return this.host
      .live()
      .filter((account) => this.has(account.id))
      .map((account) => ({ id: account.id, label: account.label }));
  }
}
