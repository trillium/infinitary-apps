import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { setupTokenAccountId } from "../claude/setupTokens";
import type { AccountRecord } from "./accountRecord";
import { SetupTokenAccounts } from "./setupTokenAccounts";

/**
 * Review of INA-16: adopting the token files writes the registry only when a
 * row changed, because a write that changes nothing can still replace a
 * registry that was cut short.
 */

const ROOM = "room@example.com";

function world() {
  const root = scratchDir("infinitary-setup-token-accounts-");
  const tokens = join(root, "tokens");
  mkdirSync(tokens, { recursive: true });
  writeFileSync(join(tokens, `${ROOM}.token`), "stand-in-token");
  const rows: AccountRecord[] = [];
  let saves = 0;
  const adopted = new SetupTokenAccounts({
    accounts: () => rows,
    live: () => rows,
    storeDir: (providerId, accountId) => join(root, "accounts", providerId, accountId),
    forget: (account) => {
      rows.splice(rows.indexOf(account), 1);
    },
    save: () => {
      saves += 1;
    },
    unread: () => false,
    now: () => 1,
  });
  return { tokens, rows, adopted, saves: () => saves };
}

describe("adopting setup-token files", () => {
  it("saves the registry for a new account and a dropped file, and for nothing else", () => {
    const { tokens, rows, adopted, saves } = world();
    adopted.adopt(tokens);
    expect(rows.map((row) => row.id)).toEqual([setupTokenAccountId(ROOM)]);
    expect(saves()).toBe(1);
    adopted.adopt(tokens);
    adopted.adopt(tokens);
    expect(saves()).toBe(1);
    rmSync(join(tokens, `${ROOM}.token`));
    adopted.adopt(tokens);
    expect(rows).toEqual([]);
    expect(saves()).toBe(2);
    adopted.adopt(tokens);
    expect(saves()).toBe(2);
  });

  it("saves when a row's label or switch differs from what the file names", () => {
    const { tokens, rows, adopted, saves } = world();
    adopted.adopt(tokens);
    const row = rows[0];
    if (!row) throw new Error("The file's account was not adopted.");
    row.enabled = false;
    adopted.adopt(tokens);
    expect(row.enabled).toBe(true);
    expect(saves()).toBe(2);
  });
});
