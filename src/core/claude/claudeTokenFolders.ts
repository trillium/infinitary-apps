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
  claudeTokenFolder,
  defaultTokenFolder,
  describeTokenFolder,
  forgetTokenFolderPick,
  makeTokenFilePrivate,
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
  /** The app's data folder. Callers still pass it; a pin is no longer kept here. */
  dir: string;
  /** Stand-ins for tests; production reads the real environment and client. */
  mint?: Partial<MintDeps>;
  env?: NodeJS.ProcessEnv;
  uid?: number | undefined;
};

export function claudeTokenFoldersFor(deps: TokenFoldersDeps): ClaudeTokenFolders {
  const folder = () => claudeTokenFolder() ?? defaultTokenFolder();
  const claude = deps.mint?.claude ?? (() => primeClaudeExecutable());
  const mints = new TokenMints({
    folder,
    claude,
    env: () => hostEnv(),
    onKept: forgetTokenFolderPick,
    ...deps.mint,
  });
  const view = async (): Promise<ClaudeTokenFolderView> =>
    describeTokenFolder({
      ...("uid" in deps ? { uid: deps.uid } : {}),
      ...(deps.env ? { env: deps.env } : {}),
      canAdd: (deps.mint?.platform ?? hostPlatform()) !== "win32" && (await claude()) !== undefined,
    });
  return {
    view,
    async change(change) {
      const refused = !(await makeTokenFilePrivate(change.name));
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
