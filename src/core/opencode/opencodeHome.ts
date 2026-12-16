import { join } from "node:path";
import type { CutOff } from "@shared/authFailure";
import { OPENCODE_FREE_PROVIDER_ID } from "@shared/opencode";
import type { CatalogReader } from "../models/servedModels";
import type { AppPaths } from "../paths";
import type { SessionFactory } from "../session/session";
import { readOffered } from "./opencodeAuth";
import { OpenCodeOffers, openCodeAvailableModels } from "./opencodeModels";
import { OpenCodeAuthBackend, type OpenCodeAuthDeps } from "./opencodeAuth";
import { createOpenCodeSessionFactory } from "./session";
import type { OpenCodeProgram } from "./opencodeSession";

/**
 * This computer's OpenCode free-model account: no sign-in, the installed
 * program, and the models it last offered. A changed offer re-reads that
 * account's list.
 */
export class OpenCodeHome {
  readonly backend: OpenCodeAuthBackend;
  readonly offers = new OpenCodeOffers();

  constructor(
    private readonly accountsDir: string,
    private readonly deps: OpenCodeAuthDeps & { program?: OpenCodeProgram } = {},
  ) {
    this.backend = new OpenCodeAuthBackend(deps);
  }

  /** The models a connected account offers: a live reading, then the file login wrote, then the typed list. */
  catalogReader(): CatalogReader {
    return async ({ accountId }) => {
      const live = this.offers.models(accountId);
      const saved = live ?? readOffered(join(this.accountsDir, OPENCODE_FREE_PROVIDER_ID, accountId));
      return { status: "ok", models: saved ?? openCodeAvailableModels() };
    };
  }

  sessions(
    clientVersion: string,
    served: { refresh(accountId: string): Promise<unknown> },
    noteCutOff?: (accountId: string, cutOff: CutOff) => void,
  ): SessionFactory {
    return createOpenCodeSessionFactory({
      clientVersion,
      ...(this.deps.program ? { program: this.deps.program } : {}),
      ...(this.deps.env ? { env: this.deps.env } : {}),
      onOffered: (accountId, models) => {
        if (this.offers.note(accountId, models)) void served.refresh(accountId);
      },
      ...(noteCutOff ? { onCutOff: noteCutOff } : {}),
    });
  }
}

export type OpenCodeHomePaths = Pick<AppPaths, "accountsDir">;
