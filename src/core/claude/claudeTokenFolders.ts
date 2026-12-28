import type {
  ClaudeTokenChange,
  ClaudeTokenChanged,
  ClaudeTokenFolderView,
  ClaudeTokenMint,
  ClaudeTokenMintAnswer,
  ClaudeTokenMintRequest,
} from "@shared/claudeTokenFolder";
import { hostEnv } from "../hostEnv";
import { hostPlatform } from "../platform";
import { primeClaudeExecutable } from "./claudeCli";
import {
  adoptedTokenFolder,
  describeTokenFolder,
  makeTokenFilePrivate,
  type TokenRowFacts,
} from "./claudeTokenFolder";
import { type MintDeps, TokenMints } from "./claudeTokenMint";

/**
 * What Settings → Intelligence does with the folder of Claude setup tokens
 * (docs/claude-client.md, "A folder of setup tokens"): shows it, makes an
 * open token file private again, and runs the guided add. Which account the
 * crew uses is Prefer for crew work, not a pin of one file.
 */

export type ClaudeTokenFolders = {
  view(): Promise<ClaudeTokenFolderView>;
  change(change: ClaudeTokenChange): Promise<ClaudeTokenChanged>;
  mint(request: ClaudeTokenMintRequest): Promise<ClaudeTokenMintAnswer>;
};

export type TokenFoldersDeps = {
  /** Stand-ins for tests; production reads the real environment and client. */
  mint?: Partial<MintDeps>;
  env?: NodeJS.ProcessEnv;
  uid?: number | undefined;
  /** Adopts the folder again after a file is added or made private, so the account appears without a restart. */
  onAccounts?: () => Promise<void>;
  /** What the row serving a file says, so the view lists each file with its row's name and login. */
  rowOf?: (file: string) => TokenRowFacts | undefined;
};

export function claudeTokenFoldersFor(deps: TokenFoldersDeps): ClaudeTokenFolders {
  const folder = () => adoptedTokenFolder();
  const claude = deps.mint?.claude ?? (() => primeClaudeExecutable());
  const adopt = () => deps.onAccounts?.() ?? Promise.resolve();
  const mints = new TokenMints({
    folder,
    claude,
    env: () => hostEnv(),
    ...deps.mint,
    onKept: () => {
      deps.mint?.onKept?.();
      void adopt();
    },
  });
  const view = async (): Promise<ClaudeTokenFolderView> =>
    describeTokenFolder({
      ...("uid" in deps ? { uid: deps.uid } : {}),
      ...(deps.env ? { env: deps.env } : {}),
      ...(deps.rowOf ? { rowOf: deps.rowOf } : {}),
      canAdd: (deps.mint?.platform ?? hostPlatform()) !== "win32" && (await claude()) !== undefined,
    });
  return {
    view,
    async change(change) {
      // A pin is what an older view asks for; Prefer for crew work on the
      // account replaced it, so it changes nothing and is refused.
      if (change.kind === "pin") return { view: await view(), refused: true };
      const refused = !(await makeTokenFilePrivate(change.name));
      if (!refused) await adopt();
      return { view: await view(), refused };
    },
    async mint(request) {
      let mint: ClaudeTokenMint | undefined;
      if (request.kind === "start") mint = await mints.start(request.account, request.replace);
      else if (request.kind === "poll") mint = mints.poll(request.id);
      else if (request.kind === "code") mint = mints.code(request.id, request.code);
      else mint = mints.cancel(request.id);
      return { ...(mint ? { mint } : {}), view: await view() };
    },
  };
}
