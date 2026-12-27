import { randomBytes } from "node:crypto";
import { chmod, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseSetupToken } from "../claude/claudeSetupToken";

/** Same wait as the card's token path (`TOKEN_PATH_WAIT_MS`): a view that never catches up is a refusal. */
const ACCEPT_WAIT_MS = 10 * 60_000;

/**
 * A setup token the app has already saved for an account, named without its
 * value. `computer` null is the home. The id is stable for one row.
 */
export type SavedTokenRef = {
  id: string;
  computer: string | null;
  accountId: string;
};

const ACCOUNT_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._@+-]{0,127}$/;

/**
 * Saved setup-token rows that sign in as this account. A row with no login
 * email matches nothing, and two rows that both name an organization match
 * only when it is the same one. The account's own terminal row is not here:
 * it has no token login.
 */
export function savedSetupTokenRefs(
  account: { identity?: string; label?: string; organization?: string },
  holders: readonly {
    computer: string | null;
    accounts: readonly {
      id: string;
      enabled: boolean;
      tokenLogin?: string;
      organization?: string;
    }[];
  }[],
): SavedTokenRef[] {
  const wanted = (account.identity ?? account.label)?.trim().toLowerCase();
  if (!wanted?.includes("@")) return [];
  const org = account.organization?.trim().toLowerCase();
  const refs: SavedTokenRef[] = [];
  for (const holder of holders) {
    for (const row of holder.accounts) {
      if (!row.enabled) continue;
      if (row.tokenLogin?.trim().toLowerCase() !== wanted) continue;
      const theirs = row.organization?.trim().toLowerCase();
      if (org && theirs && org !== theirs) continue;
      refs.push({
        id: `${holder.computer ?? "home"}:${row.id}`,
        computer: holder.computer,
        accountId: row.id,
      });
    }
  }
  return refs;
}

/**
 * Writes one saved token into the folder the app adopts, mode 600, or refuses.
 * A refusal carries no token and no path: a thrown error from the write is
 * dropped, because its text can name the file.
 */
export async function placeSavedSetupToken(
  folder: string,
  name: string,
  token: string,
): Promise<"placed" | "refused"> {
  if (!parseSetupToken(token) || !ACCOUNT_FILE_NAME.test(name)) return "refused";
  const file = join(folder, `${name}.token`);
  const staging = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(staging, `${token}\n`, { mode: 0o600, flag: "wx" });
    await chmod(staging, 0o600);
    await rename(staging, file);
    return "placed";
  } catch {
    await rm(staging, { force: true }).catch(() => undefined);
    return "refused";
  }
}

/**
 * Tries each saved token for an account whose Claude sign-in is refused or
 * missing, and records a refusal only after that try ends without the account
 * leaving the Terminal's login. The card is raised only when every saved
 * token is refused. A token value stays inside `read` and `place`.
 */
export class SavedSetupTokenTries {
  private readonly refused = new Map<string, Set<string>>();
  private readonly inflight = new Set<string>();
  /** A try moved the account off the Terminal's login, until the view says so or the wait ends. */
  private readonly acceptedAt = new Map<string, number>();

  constructor(
    private readonly deps: {
      saved: (accountKey: string) => readonly SavedTokenRef[];
      read: (ref: SavedTokenRef) => Promise<string | undefined>;
      place: (accountKey: string, token: string) => Promise<"placed" | "refused">;
      /** The account no longer runs on the Terminal's login. */
      movedOff: (accountKey: string) => boolean;
      onDone: (accountKey: string) => void;
      /** The clock the accept wait reads; absent, an accept holds until the episode ends. */
      now?: () => number;
    },
  ) {}

  /** Drops refusals once the account has left the Terminal's login, so a later episode tries again. */
  episodeEnded(accountKey: string): void {
    this.refused.delete(accountKey);
    this.acceptedAt.delete(accountKey);
  }

  /**
   * The sign-in card stays down while a saved token is still to try, a try
   * is running, or a try has moved the account and the view has not caught
   * up. Past the token-path wait, a view that still shows the Terminal's
   * login is a refusal of that try.
   */
  holdsOff(accountKey: string): boolean {
    const accepted = this.acceptedAt.get(accountKey);
    if (accepted !== undefined) {
      const now = this.deps.now?.();
      if (now === undefined || now - accepted < ACCEPT_WAIT_MS) return true;
      this.acceptedAt.delete(accountKey);
    }
    if ([...this.inflight].some((flight) => flight.startsWith(`${accountKey}\0`))) return true;
    return this.next(accountKey) !== undefined;
  }

  listing(accountKey: string): { id: string; refused: boolean }[] {
    const refused = this.refused.get(accountKey);
    return this.deps.saved(accountKey).map((token) => ({
      id: token.id,
      refused: refused?.has(token.id) === true,
    }));
  }

  /** The first saved token that has not been refused, or none when every one has. */
  next(accountKey: string): string | undefined {
    return this.listing(accountKey).find((token) => !token.refused)?.id;
  }

  /** Starts one try. A try already running for that token is left alone. */
  tryNext(accountKey: string, tokenId: string): void {
    const flight = `${accountKey}\0${tokenId}`;
    if (
      this.acceptedAt.has(accountKey) ||
      this.inflight.has(flight) ||
      this.refused.get(accountKey)?.has(tokenId)
    )
      return;
    this.inflight.add(flight);
    void this.run(accountKey, tokenId).finally(() => {
      this.inflight.delete(flight);
      this.deps.onDone(accountKey);
    });
  }

  private mark(accountKey: string, tokenId: string): void {
    const set = this.refused.get(accountKey) ?? new Set<string>();
    set.add(tokenId);
    this.refused.set(accountKey, set);
  }

  private async run(accountKey: string, tokenId: string): Promise<void> {
    const ref = this.deps.saved(accountKey).find((token) => token.id === tokenId);
    if (!ref) {
      this.mark(accountKey, tokenId);
      return;
    }
    let token: string | undefined;
    try {
      token = await this.deps.read(ref);
    } catch {
      token = undefined;
    }
    // A value that is not a token is a refusal, and it is not handed on.
    if (!token || parseSetupToken(token) === undefined) {
      this.mark(accountKey, tokenId);
      return;
    }
    let placed: "placed" | "refused" = "refused";
    try {
      placed = await this.deps.place(accountKey, token);
    } catch {
      placed = "refused";
    }
    if (placed === "placed" && this.deps.movedOff(accountKey)) {
      this.acceptedAt.set(accountKey, this.deps.now?.() ?? 0);
      return;
    }
    this.mark(accountKey, tokenId);
  }
}
