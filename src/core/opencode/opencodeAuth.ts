import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HERE } from "@shared/deviceNames";
import * as m from "@shared/i18n/messages.generated";
import {
  OPENCODE_FREE_PROVIDER_ID,
  opencodeInstallLink,
  opencodeMissingText,
} from "@shared/opencode";
import type { ProviderUnavailable } from "@shared/providers";
import {
  type AccountBackend,
  type AccountBinding,
  type AccountLoginRequest,
  type AccountRef,
  type AccountStatus,
  statusFromHealth,
} from "../accounts/accountBackend";
import type { CredentialHealth, RenewalOutcome } from "../accounts/credentialHealth";
import { hostEnv } from "../hostEnv";
import { resolveOpencodeExecutable } from "./opencodeExecutable";
import { trainsOnPrompts } from "./opencodeModels";
import { checkOpenCodeProgram } from "./opencodeProgramCheck";
import type { OpenCodeProgram } from "./opencodeSession";

/** The allowed models the last program check offered this account. */
export const OPENCODE_OFFERED_FILE = "offered.json";

export type OpenCodeAuthDeps = {
  program?: OpenCodeProgram;
  env?: () => NodeJS.ProcessEnv;
  clientVersion?: string;
};

/**
 * The account backend for OpenCode's free models. There is no sign-in and
 * no secret: turning it on checks the installed program and keeps the
 * allowed models it offered. Renewal is unsupported because nothing expires.
 */
export class OpenCodeAuthBackend implements AccountBackend {
  readonly id = "opencode" as const;

  constructor(private readonly deps: OpenCodeAuthDeps = {}) {}

  authTypes(): ("oauth" | "api_key")[] {
    return this.programPath() ? ["oauth"] : [];
  }

  unavailable(): ProviderUnavailable | undefined {
    if (this.programPath()) return undefined;
    return {
      note: m.accountsOpenCodeInstallFirst(),
      detail: opencodeMissingText(HERE.this),
      link: opencodeInstallLink(),
    };
  }

  async login(request: AccountLoginRequest): Promise<void> {
    if (request.providerId !== OPENCODE_FREE_PROVIDER_ID) {
      throw new Error("This provider is not available to connect.");
    }
    if (request.type === "api_key") throw new Error(m.accountsOpenCodeMissing({ here: HERE.this }));
    const checked = await checkOpenCodeProgram({
      folder: request.dir,
      ...(this.deps.program ? { program: this.deps.program } : {}),
      env: this.deps.env ?? hostEnv,
      ...(this.deps.clientVersion ? { clientVersion: this.deps.clientVersion } : {}),
    });
    // A build from before the project gate reads only `models` and runs
    // what it lists anywhere, so a model that trains goes in `training`,
    // which that build never reads, even on a data folder both open.
    const models = checked.allowed.filter((model) => !trainsOnPrompts(opencodeModel(model)));
    const training = checked.allowed.filter((model) => trainsOnPrompts(opencodeModel(model)));
    writeFileSync(
      join(request.dir, OPENCODE_OFFERED_FILE),
      `${JSON.stringify({ version: checked.version, models, training }, null, 2)}\n`,
      { mode: 0o600 },
    );
  }

  async logout(): Promise<undefined> {
    return undefined;
  }

  async health(account: AccountRef): Promise<CredentialHealth> {
    if (!this.programPath()) {
      return {
        state: "needs_reauth",
        reason: "client_unavailable",
        detail: opencodeMissingText(HERE.this),
      };
    }
    const offered = readOffered(account.dir);
    if (!offered) return { state: "unsigned" };
    return { state: "healthy", authType: "oauth", identity: { label: "OpenCode" } };
  }

  async renew(): Promise<RenewalOutcome> {
    return { outcome: "unsupported" };
  }

  async status(account: AccountRef): Promise<AccountStatus> {
    return statusFromHealth(await this.health(account));
  }

  binding(): AccountBinding {
    return { via: "opencode-program" };
  }

  private programPath(): string | undefined {
    const env = this.deps.env?.() ?? hostEnv();
    const program = this.deps.program?.(env);
    if (program) return program.command;
    return resolveOpencodeExecutable(env);
  }
}

/** The models turning it on found, those that train on prompts included. */
export function readOffered(dir: string): { id: string; name: string }[] | undefined {
  try {
    const parsed = JSON.parse(readFileSync(join(dir, OPENCODE_OFFERED_FILE), "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || !("models" in parsed)) return undefined;
    const { models, training } = parsed as { models: unknown; training?: unknown };
    if (!Array.isArray(models)) return undefined;
    const rows = [...models, ...(Array.isArray(training) ? training : [])].flatMap((row) => {
      if (!row || typeof row !== "object" || !("id" in row)) return [];
      const id = (row as { id: unknown }).id;
      const name = (row as { name?: unknown }).name;
      return typeof id === "string" ? [{ id, name: typeof name === "string" ? name : id }] : [];
    });
    return rows.length > 0 ? rows : undefined;
  } catch {
    return undefined;
  }
}

function opencodeModel(model: { id: string }): { provider: string; id: string } {
  return { provider: OPENCODE_FREE_PROVIDER_ID, id: model.id };
}
