import { atUtilityQos } from "../utilityQos";
import type { ClaudeAccessSettings } from "./claudeAccess";
import { CLIENT_TOKEN_DESCRIPTOR, claudeClientSpawn } from "./claudeClientProcess";
import { type IdleClaudeQueryOptions, IdleClaudeQueryStopped } from "./claudeIdleQuery";
import {
  type ClaudeCatalogQuery,
  type ClaudeModelRow,
  claudeServedModels,
  readClaudeModelCatalog,
} from "./claudeModelCatalog";
import { CLAUDE_MODELS } from "./claudeModels";
import { redactSetupToken, setupTokenRoute } from "./claudeSetupToken";
import { across } from "./fork_sharedStores";
import { accountSessionToken, tokenCommandSet } from "./setupTokens";

/**
 * A setup-token account's model list (this fork, docs/claude-client.md, "A
 * folder of setup tokens"). Its own folder holds no login, so the installed
 * client is asked there with the token its sessions are handed, on
 * descriptor 3. For such a token Claude Code 2.1.358 keeps its served
 * catalog off (its debug log reads `[servedCatalog] off (flag)`) and answers
 * its built-in picker of aliases, which the read refuses for every other
 * account. Refused here too, the shipped list would serve alone and leave
 * the account out of the crew pick for any Claude model newer than that
 * list, as Opus 5.6 and Sonnet 5.6 were for a build whose list predated
 * them; so a token file's picker answer adds its models to the shipped list
 * (`tokenFilePickerModels`). A served catalog the client answers the token
 * is kept as any account's is.
 */

/** The parts of `SetupTokenAccounts` the read needs: whether an account is a token file's, and its token. */
export type TokenFiles = {
  has: (accountId: string) => boolean;
  token: (accountId: string) => string | undefined;
};

/** What choosing the token reads besides the file: the client's version and whether a token command is set. */
export type TokenListReads = {
  clientVersion?: () => Promise<string | undefined>;
  commandSet?: () => Promise<boolean>;
};

/**
 * How a token file's account has its list read: with the token its sessions
 * get (`accountSessionToken`); none for any other account. A token command
 * set for Claude Code wins over the file there, so it wins here too and the
 * read hands no token, and a client too old to read descriptor 3 throws, so
 * the read fails and the shipped list serves. A run that names its own token
 * program or pool hands its sessions that run's token, chosen as each one
 * starts, so its accounts' lists are read with none.
 */
export async function tokenFileListRead(
  files: TokenFiles,
  accountId: string,
  /**
   * Absent, the installed client's version and the person's own Claude
   * settings are read. A test's stand-ins name what they stand in for; one
   * that names no `commandSet` reads none set, so no unit test reads the
   * developer's own Claude settings, as `ClaudeAuthBackend`'s stand-ins do.
   */
  reads?: TokenListReads,
): Promise<{ token?: string } | undefined> {
  if (!files.has(accountId)) return undefined;
  if (setupTokenRoute() !== "none") return {};
  const handed = await accountSessionToken({
    accountId,
    route: "none",
    readRunToken: async () => undefined,
    commandSet: reads ? (reads.commandSet ?? (async () => false)) : tokenCommandSet,
    fileToken: async (id) => files.token(id),
    ...(reads?.clientVersion ? { clientVersion: reads.clientVersion } : {}),
  });
  return handed ? { token: handed.token } : {};
}

/**
 * A token file's account's list from the client's built-in picker: the
 * shipped list, then each model the picker's aliases resolve to that it
 * does not name. The shipped list stays whole because the picker names one
 * model per family, and the shipped list keeps the starters a family's
 * newer generation has not replaced yet.
 */
export function tokenFilePickerModels(
  rows: readonly ClaudeModelRow[],
): { id: string; name: string }[] {
  const shipped = CLAUDE_MODELS.map(({ id, name }) => ({ id, name }));
  const named = new Set(shipped.map((model) => model.id));
  return [...shipped, ...claudeServedModels(rows).filter((model) => !named.has(model.id))];
}

/**
 * The installed client's catalog read in `configDir` with `token` on
 * descriptor 3, at utility QoS and with the person's own Claude access
 * settings, as the other list reads run and as the token's sessions are
 * handed them (`homeSessionFactories.ts`). A failure's
 * words go to the core log (`ServedModels`), so the token is taken out of
 * them; the words are otherwise kept, since the read's failure reason is
 * told from them (`claudeListReader`).
 */
export async function readTokenModelCatalog(
  configDir: string,
  token: string,
  settings?: ClaudeAccessSettings,
  stop?: AbortSignal,
): Promise<ClaudeModelRow[]> {
  const spawn = claudeClientSpawn({ token });
  const atUtility: NonNullable<IdleClaudeQueryOptions<ClaudeCatalogQuery>["spawn"]> = (spawned) => {
    const command = atUtilityQos(spawned.command, spawned.args);
    return spawn({ ...spawned, command: command.file, args: command.args });
  };
  try {
    return await readClaudeModelCatalog({
      configDir,
      ...(settings ? { settings } : {}),
      ...(stop ? { stop } : {}),
      spawn: atUtility,
      env: { CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: String(CLIENT_TOKEN_DESCRIPTOR) },
    });
  } catch (caught) {
    throw new Error(
      redactSetupToken(caught instanceof Error ? caught.message : String(caught), token),
    );
  }
}

/**
 * An account's catalog, read with its token where a token file serves it. The
 * read stops, as one a sign-in here ends does, while another process of this
 * home rewrites the account's store (`fork_sharedStores.ts`).
 */
export const readModelCatalog = (
  configDir: string,
  token: string | undefined,
  settings: ClaudeAccessSettings,
  stop: AbortSignal,
): Promise<ClaudeModelRow[]> =>
  across.read(
    configDir,
    () =>
      token !== undefined
        ? readTokenModelCatalog(configDir, token, settings, stop)
        : readClaudeModelCatalog({ configDir, utilityQos: true, settings, stop }),
    () => new IdleClaudeQueryStopped(),
  );
