import { mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  checkAccountName,
  isSetupTokenShape,
  writePrivate,
} from "../../../scripts/setup-token-mint";
import { parseSetupToken } from "../claude/claudeSetupToken";

/**
 * A setup token the app has already saved for an account, named without its
 * value. `computer` null is the home. The id is stable for one row.
 */
export type SavedTokenRef = {
  id: string;
  computer: string | null;
  accountId: string;
};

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
 * Places one saved token in the folder the app adopts, then keeps it only if
 * the adoption joined it to the account (`joined`). A refusal removes the
 * file this try wrote and adopts again, so no stray `<name>.token` or row
 * made from it stays. A file already of that name is the person's own and is
 * never replaced. A refusal carries no token and no path: a thrown error is
 * dropped, because its text can name the file.
 */
export async function placeSavedSetupToken(options: {
  folder: string;
  name: string;
  token: string;
  /** Whether this computer's Claude client can read a setup token. */
  clientReads: () => Promise<boolean>;
  adopt: () => Promise<void>;
  joined: () => boolean;
}): Promise<"placed" | "refused"> {
  const { folder, name, token } = options;
  if (!isSetupTokenShape(token) || !parseSetupToken(token)) return "refused";
  const file = join(folder, `${name}.token`);
  let wrote = false;
  try {
    checkAccountName(name);
    if (!(await options.clientReads().catch(() => false))) return "refused";
    if (
      await stat(file).then(
        () => true,
        () => false,
      )
    )
      return "refused";
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writePrivate(file, `${token}\n`);
    wrote = true;
    await options.adopt();
    if (options.joined()) return "placed";
  } catch {
    // Falls through to the cleanup below; the error's words can name the file.
  }
  if (wrote) {
    await rm(file, { force: true }).catch(() => undefined);
    await options.adopt().catch(() => undefined);
  }
  return "refused";
}

/**
 * Tries each saved token for an account whose Claude sign-in is refused or
 * missing, and records every finished try, placed or not, as tried for the
 * episode: a placed token that moved the account ends the episode, so it
 * never matters again. The card is raised only when every saved token has
 * been tried. A token value stays inside `read` and `place`.
 */
export class SavedSetupTokenTries {
  private readonly tried = new Map<string, Set<string>>();
  private readonly inflight = new Set<string>();

  constructor(
    private readonly deps: {
      saved: (accountKey: string) => readonly SavedTokenRef[];
      read: (ref: SavedTokenRef) => Promise<string | undefined>;
      place: (accountKey: string, token: string) => Promise<"placed" | "refused">;
      onDone: (accountKey: string) => void;
    },
  ) {}

  /** Drops the record once the account has left the Terminal's login, so a later episode tries again. */
  episodeEnded(accountKey: string): void {
    this.tried.delete(accountKey);
  }

  /** The sign-in card stays down while a saved token is still to try or a try is running. */
  holdsOff(accountKey: string): boolean {
    if ([...this.inflight].some((flight) => flight.startsWith(`${accountKey}\0`))) return true;
    return this.next(accountKey) !== undefined;
  }

  /** The first saved token not yet tried, or none when every one has been. */
  next(accountKey: string): string | undefined {
    const done = this.tried.get(accountKey);
    return this.deps.saved(accountKey).find((token) => !done?.has(token.id))?.id;
  }

  /** Starts one try. A try already running for that token is left alone. */
  tryNext(accountKey: string, tokenId: string): void {
    const flight = `${accountKey}\0${tokenId}`;
    if (this.inflight.has(flight) || this.tried.get(accountKey)?.has(tokenId)) return;
    this.inflight.add(flight);
    void this.run(accountKey, tokenId).finally(() => {
      this.inflight.delete(flight);
      this.deps.onDone(accountKey);
    });
  }

  private async run(accountKey: string, tokenId: string): Promise<void> {
    const ref = this.deps.saved(accountKey).find((token) => token.id === tokenId);
    try {
      const token = ref ? await this.deps.read(ref) : undefined;
      // A value that is not a token is a refusal, and it is not handed on.
      if (token && parseSetupToken(token) !== undefined) await this.deps.place(accountKey, token);
    } catch {
      // A thrown error can carry the token; the try counts as refused.
    }
    const done = this.tried.get(accountKey) ?? new Set<string>();
    done.add(tokenId);
    this.tried.set(accountKey, done);
  }
}
