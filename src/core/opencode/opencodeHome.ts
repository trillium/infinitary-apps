import { join } from "node:path";
import { OPENCODE_FREE_PROVIDER_ID } from "@shared/opencode";
import type { CatalogReader } from "../models/servedModels";
import type { SessionFactory } from "../session/session";
import { OpenCodeAuthBackend, type OpenCodeAuthDeps, readOffered } from "./opencodeAuth";
import { OpenCodeOffers } from "./opencodeModels";
import type { OpenCodeProgram } from "./opencodeSession";
import { createOpenCodeSessionFactory } from "./session";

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

  /** The models a connected account offers: a live reading, else the file login wrote. */
  catalogReader(): CatalogReader {
    return async ({ accountId }) => {
      const live = this.offers.models(accountId);
      const saved =
        live ?? readOffered(join(this.accountsDir, OPENCODE_FREE_PROVIDER_ID, accountId));
      return { status: "ok", models: saved ?? [] };
    };
  }

  sessions(
    clientVersion: string,
    served: { refresh(accountId: string): Promise<unknown> },
  ): SessionFactory {
    return createOpenCodeSessionFactory({
      clientVersion,
      ...(this.deps.program ? { program: this.deps.program } : {}),
      ...(this.deps.env ? { env: this.deps.env } : {}),
      onOffered: (accountId, models) => {
        if (this.offers.note(accountId, models)) void served.refresh(accountId);
      },
    });
  }
}
