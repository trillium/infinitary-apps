import { OPENCODE_FREE_PROVIDER_ID, OPENCODE_MODELS_URL } from "@shared/opencode";
import type { OfferedModel } from "../acp/acpReading";
import type { CatalogReader, ServedModel } from "../models/servedModels";

/**
 * Free models whose providers do not train on prompts, from OpenCode's
 * privacy terms (Console models page, Privacy section). A model stays on
 * this list until a fix ships after the terms change. The wire id is
 * `opencode/<id>`.
 */
export type OpenCodeFreeModel = {
  readonly id: string;
  readonly name: string;
  /** OpenCode's own privacy words, as read on `read`. */
  readonly privacy: string;
  /** The day those words were read, YYYY-MM-DD. */
  readonly read: string;
  readonly link: string;
};

/**
 * Read 2026-12-13 and checked again 2026-12-14 on OpenCode's models page.
 * MiMo stays: the privacy section names no training exception.
 */
// i18n-exempt: model names and OpenCode's own privacy words, kept as read
export const OPENCODE_FREE_MODELS: readonly OpenCodeFreeModel[] = [
  {
    id: "deepseek-v4.1-flash-free",
    name: "DeepSeek V4.1 Flash Free",
    privacy: "Zero-retention. Does not use your data for model training.",
    read: "2026-12-14",
    link: OPENCODE_MODELS_URL,
  },
  {
    id: "hy4-flash-free",
    name: "Hy4 flash Free",
    privacy: "Zero-retention. Does not use your data for model training.",
    read: "2026-12-14",
    link: OPENCODE_MODELS_URL,
  },
  {
    id: "mimo-v2.6-flash-free",
    name: "MiMo-V2.6-Flash Free",
    privacy:
      "The privacy section lists no training exception. The free-model note says the team collects feedback.",
    read: "2026-12-14",
    link: OPENCODE_MODELS_URL,
  },
  {
    id: "subq-savant-1.4-free",
    name: "SubQ Savant 1.4 Free",
    privacy: "Not used for model training. Requests are retained and may be reviewed for misuse.",
    read: "2026-12-14",
    link: OPENCODE_MODELS_URL,
  },
  {
    id: "muse-ember-1.1-free",
    name: "Muse Ember 1.1 Free",
    privacy: "Not used for model training. Data is retained for 30 days.",
    read: "2026-12-14",
    link: OPENCODE_MODELS_URL,
  },
];

const BY_ID = new Map(OPENCODE_FREE_MODELS.map((model) => [model.id, model]));

/** The bare id, whether the wire named `opencode/<id>` or the id alone. */
export function bareOpenCodeModelId(id: string): string {
  const slash = id.indexOf("/");
  return slash === -1 ? id : id.slice(slash + 1);
}

/** The id the program's model choice uses. */
export function wireOpenCodeModelId(id: string): string {
  return id.includes("/") ? id : `opencode/${id}`;
}

export function isAllowedOpenCodeModel(id: string): boolean {
  return BY_ID.has(bareOpenCodeModelId(id));
}

export function openCodeFreeModel(id: string): OpenCodeFreeModel | undefined {
  return BY_ID.get(bareOpenCodeModelId(id));
}

/** The allowed models among what the program offered, in list order. */
export function allowedOffered(offered: readonly OfferedModel[]): ServedModel[] {
  const names = new Map(offered.map((model) => [bareOpenCodeModelId(model.id), model.name]));
  return OPENCODE_FREE_MODELS.filter((model) => names.has(model.id)).map((model) => ({
    id: model.id,
    name: names.get(model.id) || model.name,
  }));
}

/** The typed list, as a connected account offers it before a program reading. */
export function openCodeAvailableModels(): { provider: string; id: string; name: string }[] {
  return OPENCODE_FREE_MODELS.map((model) => ({
    provider: OPENCODE_FREE_PROVIDER_ID,
    id: model.id,
    name: model.name,
  }));
}

/**
 * The models the program last offered each account, allowed ones only.
 * Absent is the typed list, so turning the provider on places those models
 * before a later reading narrows them.
 */
export class OpenCodeOffers {
  private readonly offered = new Map<string, ServedModel[]>();

  note(accountId: string, models: readonly OfferedModel[]): boolean {
    const allowed = allowedOffered(models);
    if (allowed.length === 0) return false;
    const before = this.offered.get(accountId);
    this.offered.set(accountId, allowed);
    return !before || !sameModels(before, allowed);
  }

  models(accountId: string): ServedModel[] | undefined {
    const models = this.offered.get(accountId);
    return models ? [...models] : undefined;
  }

  reader(): CatalogReader {
    return async ({ accountId }) => {
      const models = this.offered.get(accountId);
      return {
        status: "ok",
        models: models ? [...models] : openCodeAvailableModels(),
      };
    };
  }
}

function sameModels(left: readonly ServedModel[], right: readonly ServedModel[]): boolean {
  return (
    left.length === right.length && left.every((model, index) => model.id === right[index]?.id)
  );
}
