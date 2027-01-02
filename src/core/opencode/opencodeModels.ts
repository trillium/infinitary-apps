import { parseOfferingKey } from "@shared/modelSlots";
import { OPENCODE_FREE_PROVIDER_ID, OPENCODE_MODELS_URL } from "@shared/opencode";
import { servedProviderOf } from "@shared/quota";
import type { OfferedModel } from "../acp/acpReading";
import type { ServedModel } from "../models/servedModels";

/**
 * The free models Infinitary runs, from OpenCode's privacy terms (Console
 * models page, Privacy section). A model stays on this list until a fix
 * ships after the terms change. The wire id is `opencode/<id>`.
 */
export type OpenCodeFreeModel = {
  readonly id: string;
  readonly name: string;
  /** OpenCode's own privacy words, as read on `read`. */
  readonly privacy: string;
  /** The day those words were read, YYYY-MM-DD. */
  readonly read: string;
  readonly link: string;
  /**
   * Its provider may use prompts to improve the model. Routing gives such a
   * model only work on a public MIT project (`trainsOnPrompts`,
   * docs/opencode-client.md, "Models that train on prompts").
   */
  readonly trains: boolean;
};

/**
 * The first five read 2026-12-13 and checked again 2026-12-14 on OpenCode's
 * models page; MiMo stays, since the privacy section names no training
 * exception. The models that train were read 2026-12-21. The Nemotron free
 * models stay off: NVIDIA's trial terms say to submit no confidential data,
 * which a crewmate's brief can hold whatever the project's license. The
 * first row is the program's default, so it is one that does not train.
 */
// i18n-exempt: model names and OpenCode's own privacy words, kept as read
export const OPENCODE_FREE_MODELS: readonly OpenCodeFreeModel[] = [
  {
    id: "deepseek-v4.1-flash-free",
    name: "DeepSeek V4.1 Flash Free",
    privacy: "Zero-retention. Does not use your data for model training.",
    read: "2026-12-14",
    link: OPENCODE_MODELS_URL,
    trains: false,
  },
  {
    id: "hy4-flash-free",
    name: "Hy4 flash Free",
    privacy: "Zero-retention. Does not use your data for model training.",
    read: "2026-12-14",
    link: OPENCODE_MODELS_URL,
    trains: false,
  },
  {
    id: "mimo-v2.6-flash-free",
    name: "MiMo-V2.6-Flash Free",
    privacy:
      "The privacy section lists no training exception. The free-model note says the team collects feedback.",
    read: "2026-12-14",
    link: OPENCODE_MODELS_URL,
    trains: false,
  },
  {
    id: "subq-savant-1.4-free",
    name: "SubQ Savant 1.4 Free",
    privacy: "Not used for model training. Requests are retained and may be reviewed for misuse.",
    read: "2026-12-14",
    link: OPENCODE_MODELS_URL,
    trains: false,
  },
  {
    id: "muse-ember-1.1-free",
    name: "Muse Ember 1.1 Free",
    privacy: "Not used for model training. Data is retained for 30 days.",
    read: "2026-12-14",
    link: OPENCODE_MODELS_URL,
    trains: false,
  },
  {
    id: "big-pickle",
    name: "Big Pickle",
    privacy: "During its free period, collected data may be used to improve the model.",
    read: "2026-12-21",
    link: OPENCODE_MODELS_URL,
    trains: true,
  },
  {
    id: "flint-v1.1-free",
    name: "Flint 1.1 Free",
    privacy:
      "During its free period, collected data may be used to improve the model. Data is retained for 30 days.",
    read: "2026-12-21",
    link: OPENCODE_MODELS_URL,
    trains: true,
  },
  {
    id: "iceman-free",
    name: "Iceman Free",
    privacy: "During its free period, collected data is retained and used to improve the model.",
    read: "2026-12-21",
    link: OPENCODE_MODELS_URL,
    trains: true,
  },
];

const BY_ID = new Map(OPENCODE_FREE_MODELS.map((model) => [model.id, model]));

/** The bare id, whether the wire named `opencode/<id>` or the id alone. */
export function bareOpenCodeModelId(id: string): string {
  // Another provider's prefix stays, so its model never passes as OpenCode's.
  return id.startsWith("opencode/") ? id.slice("opencode/".length) : id;
}

/** The id the program's model choice uses. */
export function wireOpenCodeModelId(id: string): string {
  return id.includes("/") ? id : `opencode/${id}`;
}

export function isAllowedOpenCodeModel(id: string): boolean {
  return BY_ID.has(bareOpenCodeModelId(id));
}

/** Whether routing may give this model only work on a public MIT project. */
export function trainsOnPrompts(model: { provider: string; id: string } | undefined): boolean {
  return (
    model !== undefined &&
    servedProviderOf(model.provider) === OPENCODE_FREE_PROVIDER_ID &&
    BY_ID.get(bareOpenCodeModelId(model.id))?.trains === true
  );
}

/**
 * Whether the model a task's record names (`provider/id`, as
 * `CrewServing.recordServedModel` writes it) trains on prompts: the fact
 * that keeps such a task from integrations and signed-in sites.
 */
export function recordedModelTrains(model: string | null | undefined): boolean {
  return model ? trainsOnPrompts(parseOfferingKey(model)) : false;
}

/** The allowed models among what the program offered, in list order. */
export function allowedOffered(offered: readonly OfferedModel[]): ServedModel[] {
  const names = new Map(offered.map((model) => [bareOpenCodeModelId(model.id), model.name]));
  return OPENCODE_FREE_MODELS.filter((model) => names.has(model.id)).map((model) => ({
    id: model.id,
    name: names.get(model.id) || model.name,
  }));
}

/**
 * The models the program last offered each account, allowed ones only. An
 * offer with none of them is kept as empty.
 */
export class OpenCodeOffers {
  private readonly offered = new Map<string, ServedModel[]>();

  note(accountId: string, models: readonly OfferedModel[]): boolean {
    const allowed = allowedOffered(models);
    const before = this.offered.get(accountId);
    this.offered.set(accountId, allowed);
    return !before || !sameModels(before, allowed);
  }

  models(accountId: string): ServedModel[] | undefined {
    const models = this.offered.get(accountId);
    return models ? [...models] : undefined;
  }
}

function sameModels(left: readonly ServedModel[], right: readonly ServedModel[]): boolean {
  return (
    left.length === right.length && left.every((model, index) => model.id === right[index]?.id)
  );
}
