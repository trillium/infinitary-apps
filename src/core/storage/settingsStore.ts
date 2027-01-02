import {
  type AccountUseWhen,
  type AccountUseWhenMap,
  accountUseWhenMapSchema,
  accountUseWhenSchema,
  type PreferEnds,
  preferEndsSchema,
  type StretchBaseline,
  stretchBaselinesSchema,
} from "@shared/accountUseWhen";
import {
  type AllowanceReaderOfferState,
  type AllowanceReaderOffers,
  allowanceReaderOffersSchema,
} from "@shared/allowanceReader";
import { ownStylesSchema } from "@shared/ambientOwn";
import { type ApprovalMode, approvalModeSchema, DEFAULT_APPROVAL_MODE } from "@shared/approvalMode";
import { accountBudgetSchema } from "@shared/budget";
import {
  type CardButtonWordsSettings,
  cardButtonWordsSettingsSchema,
  DEFAULT_CARD_BUTTON_WORDS,
} from "@shared/cardButtonWords";
import { colorThemeSchema } from "@shared/colorThemes";
import { type CostLimit, costLimitSchema, DEFAULT_COST_LIMIT } from "@shared/costLimit";
import {
  type CheatsheetPage,
  type CheatsheetSettings,
  cheatsheetPageSchema,
  cheatsheetSettingsSchema,
  DEFAULT_CHEATSHEET,
  DEFAULT_CHEATSHEET_PAGE,
} from "@shared/cursorlessCheatsheet";
import {
  type CursorlessEngineSettings,
  cursorlessEngineSchema,
  DEFAULT_CURSORLESS_ENGINE,
} from "@shared/cursorlessEngine";
import {
  DEFAULT_DECISIONS,
  type DecisionModelId,
  type DecisionRefusals,
  type DecisionsSettings,
  decisionModelIdSchema,
  decisionRefusalsSchema,
  decisionsSettingsSchema,
} from "@shared/decisions";
import { type DecisionUseSwitches, decisionUseSwitchesSchema } from "@shared/decisionUses";
import { DEFAULT_DICTATION, type DictationKey, dictationSettingsSchema } from "@shared/dictation";
import { EMPTY_FIRST_RUN, type FirstRunRecord, firstRunRecordSchema } from "@shared/firstRun";
import { fontChoicesSchema } from "@shared/fonts";
import {
  DEFAULT_WEEKLY_PACE,
  type PaceRecord,
  paceRecordSchema,
  type WeeklyPaceSetting,
  weeklyPaceSettingSchema,
} from "@shared/fork_weeklyPace";
import {
  DEFAULT_HATS,
  HAT_STABILITY_CHOICES,
  type HatsSettings,
  hatsSettingsSchema,
} from "@shared/hats";
import {
  approvedHookSchema,
  type SavedHooks,
  savedHooksSchema,
  writtenHookSchema,
} from "@shared/hooks";
import type { ImageGenerationChoice, ImageGenerationRow } from "@shared/imageGeneration";
import {
  DEFAULT_KEPT_FILES_LENGTH,
  type KeptFilesLength,
  type KeptFilesThere,
  keptFilesLengthSchema,
  keptFilesThereSchema,
} from "@shared/keptFiles";
import { readSavedKeymap, type SavedKeymap, type SavedKeymapRead } from "@shared/keymap";
import {
  DEFAULT_LINE_ENDERS,
  type LineEnderSettings,
  lineEnderSettingsSchema,
} from "@shared/lineEnders";
import {
  DEFAULT_LIVE_VOICE,
  EARLIER_GPT_LIVE_MODEL,
  GPT_LIVE_MODEL,
  type LiveVoiceSettings,
  liveVoiceSettingsSchema,
} from "@shared/liveVoice";
import {
  DEFAULT_LIVE_VOICE_STYLE,
  type LiveVoiceStyleSettings,
  liveVoiceStyleSettingsSchema,
} from "@shared/liveVoiceStyle";
import {
  DEFAULT_LOCAL_ORCHESTRATOR_SETTING,
  type LocalOrchestratorSetting,
  localOrchestratorSettingSchema,
} from "@shared/localOrchestrator";
import {
  EMPTY_MODEL_SLOTS,
  type ModelSlotsState,
  modelSlotsStateSchema,
  type SavedServedStarters,
  type ServedBaselines,
  savedServedStartersSchema,
  servedBaselinesSchema,
} from "@shared/modelSlots";
import { type ModelUseWhen, type ModelUseWhenMap, modelUseWhenSchema } from "@shared/modelUseWhen";
import { type OfferDecline, offerDeclinesSchema } from "@shared/offerAnswers";
import { ownColorThemesSchema, type SavedOwnTheme } from "@shared/ownColorThemes";
import type { OwnList, OwnListChange } from "@shared/ownList";
import {
  type Appearance,
  ambientStyleSchema,
  ambientVolumeSchema,
  appearanceSchema,
  crewLabelsOf,
  DEFAULT_AMBIENT_VOLUME,
  DEFAULT_APPEARANCE,
  DEFAULT_CREW_LABELS,
  DEFAULT_LAYOUT,
  DEFAULT_PERSONAL_PANELS,
  foldAmbientPause,
  joinSize,
  type Layout,
  languageChoiceSchema,
  layoutSchema,
  type PersonalPanels,
  panelArrangementSchema,
  panelProjectsSchema,
  personalPanelsSchema,
  splitSize,
  themeSchema,
} from "@shared/preferences";
import {
  type PiModelRefView,
  piModelRefViewSchema,
  type RoutingSettings,
  routingSettingsSchema,
} from "@shared/quota";
import {
  NO_RECOMMENDATION_TOOL,
  type RecommendationToolSetting,
  recommendationToolSchema,
} from "@shared/recommendationTool";
import {
  type ReleaseTrackingRecord,
  releaseTrackingSchema,
  UNKNOWN_RELEASE_TRACKING,
} from "@shared/releaseTracking";
import { DEFAULT_SHARING, type Sharing, sharingSchema } from "@shared/sharing";
import { DEFAULT_SUMMARY_POINT, type SummaryPoint, summaryPointSchema } from "@shared/summaryPoint";
import { tagCheckReachSchema } from "@shared/tagCheck";
import { joinLooks, splitLooks, themeLooksSchema } from "@shared/themeLook";
import { type VideoGenerationChoice, videoModelSchema } from "@shared/videoGeneration";
import {
  isSearchService,
  type SearchService,
  searchServiceSchema,
  type WebSearchChoice,
  type WebSearchRow,
} from "@shared/webSearch";
import { placedTaskIdSchema } from "@shared/workIdentity";
import { usageWrappedSavedSchema } from "@shared/wrappedPicture";
import { z } from "zod";
import { runbookStateSchema } from "../../shared/runbooks";
import { type LeftCommand, leftCommandSchema } from "../orchestrator/commandWakes";
import { type InterruptedRun, interruptedRunSchema } from "../orchestrator/firstmateInterrupt";
import { type SeatDigestEntry, seatDigestEntrySchema } from "../orchestrator/seatDigest";
import { noteSave } from "./changeTurns";
import { ComputerDictation } from "./computerDictation";
import type { AppDatabase } from "./db";
import { prepared } from "./statements";

const personalSeenSchema = z.object({ version: z.string(), since: z.number() });

const dockSchema = z.object({ showInDock: z.boolean() });

const projectsFolderSchema = z.object({ path: z.string().min(1) });

const firstmateMovedFromSchema = z.object({
  providerId: z.string(),
  accountId: z.string(),
  class: z.enum(["signed_out", "no_headroom", "refused", "client", "unavailable"]),
  offered: z.boolean().optional(),
});

/** A check of existing tasks kept across a restart (`getTagCheck`). */
const savedTagCheckSchema = z.strictObject({
  projectId: z.string().min(1),
  reach: tagCheckReachSchema,
  tagIds: z.array(z.string().min(1)).min(1).nullable(),
  at: z.number().finite(),
  total: z.number().int().nonnegative(),
});
export type SavedTagCheck = z.infer<typeof savedTagCheckSchema>;

export type FirstmateMovedFrom = z.infer<typeof firstmateMovedFromSchema>;

const reloadTokensSchema = z.number().int().positive();

/**
 * The size the first mate's conversation starts each stretch at
 * (`SeatSummaryPoint`, its one writer): `tokens` sets its summary point,
 * `lower` is a newer, smaller reload the point has not taken yet, and
 * `measuring` waits for the next whole context.
 */
const firstmateReloadSchema = z.object({
  conversation: z.string().min(1),
  tokens: reloadTokensSchema.optional(),
  lower: reloadTokensSchema.optional(),
  measuring: z.boolean().optional(),
});
export type FirstmateReload = z.infer<typeof firstmateReloadSchema>;

const firstmatePausedSchema = z.object({
  accountId: z.string(),
  class: z.enum(["signed_out", "no_headroom", "refused", "client", "unavailable"]),
  move: z.string().optional(),
  /** The spending budget that is spent, so a changed one is a new pause (`SeatPause.budget`). */
  budget: accountBudgetSchema.optional(),
});
export type FirstmatePaused = z.infer<typeof firstmatePausedSchema>;

const preferredSwitchesSchema = z.record(
  z.string(),
  z.object({ accountId: z.string(), model: z.string() }),
);
export type PreferredSwitches = z.infer<typeof preferredSwitchesSchema>;

/** What one launch left behind for the next one to read (Step 5). */
export const launchRecordSchema = z.object({
  /** True while a launch has not settled; a launch that finds it true is after a crash. */
  pending: z.boolean(),
  /** Consecutive launches that ended before settling. */
  earlyCrashes: z.number().int().min(0),
});
export type LaunchRecord = z.infer<typeof launchRecordSchema>;

/** The `panel-arrangement` row: where every panel sits, and the last More pick. */
const panelArrangementRowSchema = z.strictObject({
  arrangement: panelArrangementSchema,
  morePick: z.string().min(1).max(64).optional(),
});

/** The `panel-projects` row: the projects each panel shows in (`src/shared/panelProjects.ts`). */
const panelProjectsRowSchema = z.strictObject({ panels: panelProjectsSchema });

/** The `pressed-panels` row: the panels the captain has pressed in, by their keys (`PanelPresses`). */
const pressedPanelsRowSchema = z.strictObject({ panels: z.array(z.string().min(1)) });

/** The `card-maximize` row: whether Keep cards maximized is on, and whether cards are maximized now. */
const cardMaximizeRowSchema = z.strictObject({
  keep: z.boolean(),
  maximized: z.boolean(),
});

/** The `language` row: the language the captain chose (docs/i18n.md, "The language choice"). */
const languageRowSchema = z.strictObject({ language: languageChoiceSchema });

/** The `usage-wrapped` row: the Wrapped view's last options (docs/usage.md, "Wrapped"). */
const usageWrappedRowSchema = z.strictObject({ choices: usageWrappedSavedSchema });

/** The `usage-wrapped-opened` row: the local day Wrapped last opened (docs/usage.md, "The December door"). */
const usageWrappedOpenedRowSchema = z.strictObject({
  on: appearanceSchema.shape.usageWrappedOpened.unwrap(),
});

/** The `fonts` row: the fonts the captain chose (docs/fonts.md). */
const fontsRowSchema = z.strictObject({ fonts: fontChoicesSchema });

/** The `ambient-music` row: the ambient music's switch and volume (docs/ambient-music.md). */
const ambientMusicRowSchema = z.strictObject({ on: z.boolean(), volume: ambientVolumeSchema });

/** The `ambient-style` row: which style the ambient music plays (docs/ambient-music.md). */
const ambientStyleRowSchema = z.strictObject({ style: ambientStyleSchema });
const hatStabilityRowSchema = z.strictObject({ stability: z.enum(HAT_STABILITY_CHOICES) });
/** The `hats-empty-boxes` row: the empty-box hats' switch and answers, each kept while absent from a save. */
const hatsEmptyBoxesRowSchema = hatsSettingsSchema
  .pick({ emptyBoxes: true, noHintBox: true, hatWrites: true })
  .strict();
/** The `ambient-own-styles` row: the person's own styles (docs/ambient-music.md, "Your own styles"). */
const ambientOwnRowSchema = z.strictObject({ styles: ownStylesSchema });
/**
 * The `color-theme` row: the chosen color theme and the base it was chosen on
 * (docs/themes.md). The base is kept beside it because an older build writes
 * only the `appearance` row: a base that no longer matches is its switch.
 */
const colorThemeRowSchema = z.strictObject({ theme: colorThemeSchema, base: themeSchema });
/**
 * The `web-search` row: the switches of the plan rows and Exa Free, the
 * value part 3 of the Web search list wrote. A build without added services
 * rewrites it whole, so the services live under a row of their own; a row's
 * switch a newer build adds stays as written.
 */
const savedWebSearchSchema = z.looseObject({
  codex: z.boolean().optional(),
  claude: z.boolean().optional(),
  exa: z.boolean().optional(),
});
type SavedWebSearch = z.infer<typeof savedWebSearchSchema>;

/** The `image-generation` row: each row's switch, kept loose so a newer build's rows stay. */
const savedImageGenerationSchema = z.looseObject({
  codex: z.boolean().optional(),
  grok: z.boolean().optional(),
});

/** The `video-generation` row, kept loose so what a newer build adds stays. */
const savedVideoGenerationSchema = z.looseObject({
  grok: z.boolean().optional(),
  // A model only a newer build knows reads as none chosen, and leaves the switch readable.
  model: videoModelSchema.optional().catch(undefined),
});

/**
 * An added search service as saved under `web-search-services`: its key's
 * Secrets reference (never the key), its switch when turned off and whether
 * the service last refused the key. `service` is read as any name, so a
 * service a newer build added keeps its place, switch and key here.
 */
const savedServiceSchema = z.looseObject({
  service: z.string().min(1),
  ref: z.string().min(1),
  allowed: z.literal(false).optional(),
  refused: z.literal(true).optional(),
});
type SavedService = z.infer<typeof savedServiceSchema>;
/** Each entry is read on its own, so one a newer build writes in another shape hides no other. */
const savedServicesSchema = z.looseObject({ services: z.array(z.unknown()) });
const readService = (entry: unknown): SavedService | undefined => {
  const parsed = savedServiceSchema.safeParse(entry);
  return parsed.success ? parsed.data : undefined;
};
export type SavedSearchService = { service: SearchService; ref: string; refused?: true };

/**
 * The `decision-keys` row: each native decision model's key as its Secrets
 * reference, never the key (docs/decision-models.md, "Egress and opt-in").
 * A model a newer build added keeps its reference here as written.
 */
const savedDecisionKeysSchema = z.looseObject({ keys: z.record(z.string(), z.unknown()) });
/** The `live-voice-key` row: the Gemini key's Secrets reference, never the key. */
const savedLiveVoiceKeySchema = z.looseObject({ ref: z.string().min(1) });
const LIVE_VOICE_KEY_ROWS = ["live-voice-key", "live-voice-openai-key"] as const;

/** The `own-color-themes` row: the person's own color themes (docs/themes.md, "Your own themes"). */
const ownColorThemesRowSchema = z.strictObject({ themes: ownColorThemesSchema });
/** The `own-theme-looks` row: their looks by theme id, apart since an older build reads the themes' row strictly. */
const ownThemeLooksRowSchema = z.strictObject({ looks: themeLooksSchema });

/**
 * The `crew-labels` row's choice, Task key or Short title: Model and Off are
 * the look's `showCrewModelNames`, and anything else in the row reads as none.
 */
function crewLabelsRow(saved: unknown): { crewLabels?: "key" | "short" } {
  return saved === "key" || saved === "short" ? { crewLabels: saved } : {};
}

/** The `crew-grouping` row's choice, by project or none; anything else reads as by computer. */
function crewGroupingRow(saved: unknown): { crewGrouping?: "project" | "none" } {
  return saved === "project" || saved === "none" ? { crewGrouping: saved } : {};
}

/** Says the look's crew labels had their one move to Short title (`SettingsStore.getAppearance`). */
const CREW_LABELS_MOVED = "crew-labels-short-v1";

/** The row naming the first mate's rolling Claude session (`getFirstmateClaudeSession`). */
export const FIRSTMATE_CLAUDE_SESSION = "firstmate-claude-session";

export class SettingsStore {
  private projection: Map<string, unknown> | undefined;

  /** Share validated settings only for one synchronous derived read. */
  readProjection<T>(read: () => T): T {
    if (this.projection) return read();
    this.projection = new Map();
    try {
      return read();
    } finally {
      this.projection = undefined;
    }
  }

  private projected<T>(key: string, read: () => T): T {
    if (this.projection?.has(key)) return this.projection.get(key) as T;
    const value = read();
    this.projection?.set(key, value);
    return value;
  }

  /** Learned points per listed-price dollar, keyed by login pool and window (INF-443). */
  getAllowancePrices(): Record<string, number> {
    const parsed = z
      .record(z.string(), z.number().positive().finite())
      .safeParse(this.get("allowance-prices"));
    return parsed.success ? parsed.data : {};
  }

  setAllowancePrices(prices: Record<string, number>): void {
    this.set("allowance-prices", prices);
  }

  /** The first mate's reader offers by account id (docs/quota.md, "Offering a reader"). */
  allowanceReaderOffers(): AllowanceReaderOffers {
    const parsed = allowanceReaderOffersSchema.safeParse(this.get("allowance-reader-offers"));
    return parsed.success ? parsed.data : {};
  }

  setAllowanceReaderOffer(accountId: string, state: AllowanceReaderOfferState, at: number): void {
    this.set("allowance-reader-offers", {
      ...this.allowanceReaderOffers(),
      [accountId]: { state, at },
    });
  }

  /**
   * Every account's Use when rule by account key (`accountKeyOn`), kept at
   * the home for this Mac's accounts and every computer's alike
   * (docs/use-when.md). An entry that does not parse is left out, so one
   * hand-edited rule never turns off the others.
   */
  accountUseWhen(): AccountUseWhenMap {
    const raw = this.get("account-use-when");
    const whole = accountUseWhenMapSchema.safeParse(raw);
    if (whole.success) return whole.data;
    if (typeof raw !== "object" || raw === null) return {};
    const kept: AccountUseWhenMap = {};
    for (const [key, value] of Object.entries(raw)) {
      const one = accountUseWhenSchema.safeParse(value);
      if (one.success) kept[key] = one.data;
    }
    return kept;
  }

  /** Saves an account's rule; null puts it back to By the rules with no condition. */
  setAccountUseWhen(accountKey: string, rule: AccountUseWhen | null): void {
    const all = this.accountUseWhen();
    if (rule === null) delete all[accountKey];
    else all[accountKey] = accountUseWhenSchema.parse(rule);
    this.set("account-use-when", all);
  }

  /** Weekly pace's switch and Use it all until (docs/fork_weekly-pace.md). */
  weeklyPace(): WeeklyPaceSetting {
    const saved = weeklyPaceSettingSchema.safeParse(this.get("weekly-pace"));
    return saved.success ? saved.data : DEFAULT_WEEKLY_PACE;
  }

  setWeeklyPace(setting: WeeklyPaceSetting): void {
    this.set("weekly-pace", weeklyPaceSettingSchema.parse(setting));
  }

  /** When pacing begins, and the use readings behind the 48-hour rate. */
  paceRecord(): PaceRecord {
    const saved = paceRecordSchema.safeParse(this.get("weekly-pace-record"));
    return saved.success ? saved.data : { samples: [] };
  }

  setPaceRecord(record: PaceRecord): void {
    this.set("weekly-pace-record", record);
  }

  /**
   * The person's Recommendation tool (docs/use-when.md, "Asking my tool"): none,
   * an address or a command. A saved value that does not parse reads as none.
   */
  recommendationTool(): RecommendationToolSetting {
    const parsed = recommendationToolSchema.safeParse(this.get("recommendation-tool"));
    return parsed.success ? parsed.data : NO_RECOMMENDATION_TOOL;
  }

  setRecommendationTool(setting: RecommendationToolSetting): void {
    this.set("recommendation-tool", recommendationToolSchema.parse(setting));
  }

  /**
   * Every model's Use when rule by offering key (`provider/id`), kept at the
   * home (docs/use-when.md, "On a model"). An entry that does not parse is
   * left out, so one hand-edited rule never turns off the others.
   */
  modelUseWhen(): ModelUseWhenMap {
    const raw = this.get("model-use-when");
    if (typeof raw !== "object" || raw === null) return {};
    const kept: ModelUseWhenMap = {};
    for (const [key, value] of Object.entries(raw)) {
      const one = modelUseWhenSchema.safeParse(value);
      if (one.success && one.data.when.length > 0) kept[key] = one.data;
    }
    return kept;
  }

  /** Saves a model's rule; null, or a rule with no condition, puts it back to always. */
  setModelUseWhen(key: string, rule: ModelUseWhen | null): void {
    const all = this.modelUseWhen();
    const parsed = rule === null ? null : modelUseWhenSchema.parse(rule);
    if (parsed === null || parsed.when.length === 0) delete all[key];
    else all[key] = parsed;
    this.set("model-use-when", all);
  }

  /** When each account's Prefer for crew work ends, in ms, by account key; no entry holds until switched back. */
  preferEnds(): PreferEnds {
    const parsed = preferEndsSchema.safeParse(this.get("account-prefer-ends"));
    return parsed.success ? parsed.data : {};
  }

  setPreferEnd(accountKey: string, endsAt: number | null): void {
    const all = this.preferEnds();
    if (endsAt === null) delete all[accountKey];
    else all[accountKey] = endsAt;
    this.set("account-prefer-ends", all);
  }

  /** The percent left each account's share condition counts from, by account key (`stretchStart`). */
  stretchBaselines(): Record<string, StretchBaseline> {
    const parsed = stretchBaselinesSchema.safeParse(this.get("account-use-when-stretch"));
    return parsed.success ? parsed.data : {};
  }

  setStretchBaseline(accountKey: string, baseline: StretchBaseline): void {
    this.set("account-use-when-stretch", { ...this.stretchBaselines(), [accountKey]: baseline });
  }

  constructor(
    private readonly db: AppDatabase,
    /**
     * The dictation key until the person picks one: right ⌥ on a Mac, right
     * Ctrl on Linux, where right Alt types accents (src/shared/platform.ts,
     * `desktopConventions`). The core passes its host's.
     */
    private readonly dictationKey: DictationKey = DEFAULT_DICTATION.key,
  ) {}

  private has(key: string): boolean {
    return prepared(this.db, "SELECT 1 FROM settings WHERE key = ?").get(key) !== undefined;
  }

  private get(key: string): unknown {
    const row = prepared(this.db, "SELECT value FROM settings WHERE key = ?").get(key) as
      | { value: string }
      | undefined;
    if (!row) return undefined;
    try {
      return JSON.parse(row.value);
    } catch {
      return undefined;
    }
  }

  private set(key: string, value: unknown): void {
    noteSave(this.db, key);
    this.projection?.delete(key);
    this.db
      .prepare(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(key, JSON.stringify(value));
  }

  /**
   * The rows under one prefix, for a fork feature that keeps its own facts in
   * the settings table (the project map, docs/project-stages.md), so this
   * class stays the table's one writer. A row is present or absent apart from
   * whether it parses: `has` says it exists, `get` its JSON or undefined.
   */
  prefixed(prefix: string) {
    return {
      has: (key: string) => this.has(prefix + key),
      get: (key: string) => this.get(prefix + key),
      set: (key: string, value: unknown) => this.set(prefix + key, value),
      remove: (key: string) => this.remove(prefix + key),
      keys: () =>
        (
          this.db
            // i18n-exempt: SQL
            .prepare("SELECT key FROM settings WHERE key >= ? AND key < ?")
            .all(prefix, `${prefix}\u{10ffff}`) as { key: string }[]
        ).map((row) => row.key.slice(prefix.length)),
    };
  }

  private remove(key: string): void {
    noteSave(this.db, key);
    this.projection?.delete(key);
    this.db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  }

  fseventsdRestartPending(deviceId: string | null): string | undefined {
    const value = this.get(`file-events:pending:${deviceId ?? "home"}`);
    return typeof value === "string" ? value : undefined;
  }

  setFseventsdRestartPending(deviceId: string | null, incident?: string): void {
    const key = `file-events:pending:${deviceId ?? "home"}`;
    if (incident === undefined) this.remove(key);
    else this.set(key, incident);
  }

  fseventsdAutoNoted(deviceId: string | null): number | undefined {
    const value = this.get(`file-events:auto-noted:${deviceId ?? "home"}`);
    return typeof value === "number" ? value : undefined;
  }

  setFseventsdAutoNoted(deviceId: string | null, at: number): void {
    this.set(`file-events:auto-noted:${deviceId ?? "home"}`, at);
  }

  /** The computers whose last reading named their automatic restart on, by name. */
  fseventsdOptedIn(): { computerId: string | null; name: string }[] {
    const value = this.get("file-events:opted-in");
    if (!Array.isArray(value)) return [];
    return value.flatMap((entry) =>
      entry &&
      typeof entry === "object" &&
      typeof entry.name === "string" &&
      (entry.computerId === null || typeof entry.computerId === "string")
        ? [{ computerId: entry.computerId as string | null, name: entry.name as string }]
        : [],
    );
  }

  setFseventsdOptedIn(computerId: string | null, name?: string): void {
    const rest = this.fseventsdOptedIn().filter((entry) => entry.computerId !== computerId);
    const next = name === undefined ? rest : [...rest, { computerId, name }];
    if (next.length === 0) this.remove("file-events:opted-in");
    else this.set("file-events:opted-in", next);
  }

  getRoutingSettings(): RoutingSettings {
    return this.projected("routing", () => {
      const parsed = routingSettingsSchema.safeParse(this.get("routing"));
      return parsed.success
        ? { ...parsed.data, dynamicRouting: true }
        : { dynamicRouting: true, pins: [] };
    });
  }

  setRoutingSettings(settings: RoutingSettings): void {
    if (!settings.dynamicRouting) return; // A legacy client cannot turn routing off.
    const current = this.getRoutingSettings();
    const dormant = current.dormantPins;
    if (dormant?.length && settings.dormantPins === undefined) return;
    const dormantPins = settings.dormantPins?.length === 0 ? undefined : dormant;
    this.set("routing", {
      dynamicRouting: true,
      pins: settings.pins,
      ...(dormantPins?.length ? { dormantPins } : {}),
    });
  }

  /**
   * The install's model-slot record. An offering absent from `assignments`
   * is off; an offering absent from `seen` has never been seeded.
   */
  getModelSlots(): ModelSlotsState {
    return this.projected("model-slots", () => {
      const parsed = modelSlotsStateSchema.safeParse(this.get("model-slots"));
      return parsed.success ? parsed.data : { ...EMPTY_MODEL_SLOTS, assignments: {}, seen: [] };
    });
  }

  setModelSlots(state: ModelSlotsState): void {
    this.set("model-slots", state);
  }

  /** The last successful catalog read per account (docs/model-lists.md). */
  getServedBaselines(): ServedBaselines {
    const parsed = servedBaselinesSchema.safeParse(this.get("served-baselines"));
    return parsed.success ? parsed.data : {};
  }

  setServedBaselines(baselines: ServedBaselines): void {
    this.set("served-baselines", baselines);
  }

  /** The served starter list as last read (docs/model-lists.md), or none. */
  getServedStarters(): SavedServedStarters | null {
    const parsed = savedServedStartersSchema.safeParse(this.get("served-starters"));
    return parsed.success ? parsed.data : null;
  }

  setServedStarters(saved: SavedServedStarters): void {
    this.set("served-starters", saved);
  }

  /**
   * Which model answers typed decisions, and whether a native one's egress
   * is on (S7, `src/shared/decisions.ts`). Absent - every install before
   * S7, and every fresh one - is the adapter's own walk over the cheapest
   * slotted model, which is what the app already did. The KEY is not here:
   * it lives in its own 0700 store, so this row carries no secret.
   */
  getDecisions(): DecisionsSettings {
    const parsed = decisionsSettingsSchema.safeParse(this.get("decisions"));
    return parsed.success ? parsed.data : DEFAULT_DECISIONS;
  }

  private readonly decisionListeners = new Set<() => void>();
  /** Hears every change to the decisions row or the use switches. */
  onDecisionsChanged(listener: () => void): () => void {
    this.decisionListeners.add(listener);
    return () => this.decisionListeners.delete(listener);
  }

  setDecisions(decisions: DecisionsSettings): void {
    this.set("decisions", decisions);
    this.decisionsChanged();
  }

  /**
   * The person's decision model use switches (`src/shared/decisionUses.ts`),
   * a row of their own so an older build reading the decisions row never
   * meets a field it does not know. Absent or unreadable: every use at its
   * kind's default.
   */
  getDecisionUses(): DecisionUseSwitches {
    const parsed = decisionUseSwitchesSchema.safeParse(this.get("decision-uses"));
    return parsed.success ? parsed.data : {};
  }

  setDecisionUses(switches: DecisionUseSwitches): void {
    this.set("decision-uses", switches);
    this.decisionsChanged();
  }

  /**
   * The provider decision models whose test question was refused on this
   * home (`src/shared/decisions.ts`), a row of its own for the same reason as
   * the use switches. Absent or unreadable: none.
   */
  getDecisionRefusals(): DecisionRefusals {
    const parsed = decisionRefusalsSchema.safeParse(this.get("decision-refusals"));
    return parsed.success ? parsed.data : {};
  }

  setDecisionRefusals(refusals: DecisionRefusals): void {
    this.set("decision-refusals", refusals);
    this.decisionsChanged();
  }

  /**
   * The Secrets reference of each native decision model's key this build
   * knows; a value it cannot read names none.
   */
  getDecisionKeys(): Partial<Record<DecisionModelId, string>> {
    const keys = this.savedDecisionKeys() ?? {};
    return Object.fromEntries(
      Object.entries(keys).filter(
        ([id, ref]) =>
          decisionModelIdSchema.safeParse(id).success && typeof ref === "string" && ref.length > 0,
      ),
    );
  }

  /**
   * Every reference the row names, a newer build's models included, or
   * undefined when the row or any entry in it cannot be read, so Secrets
   * forgets no key it may name.
   */
  readDecisionKeys(): string[] | undefined {
    const keys = this.savedDecisionKeys();
    if (!keys) return undefined;
    const refs = Object.values(keys);
    return refs.every((ref): ref is string => typeof ref === "string" && ref.length > 0)
      ? refs
      : undefined;
  }

  /**
   * Names `ref` as the model's key, or none. A row it cannot read is never
   * written over, since it may name keys in Secrets.
   */
  setDecisionKey(id: DecisionModelId, ref: string | undefined): void {
    const keys = this.savedDecisionKeys();
    if (!keys) throw new Error("The saved decision model keys cannot be read.");
    const parsed = savedDecisionKeysSchema.safeParse(this.get("decision-keys"));
    const { [id]: _was, ...others } = keys;
    this.set("decision-keys", {
      ...(parsed.success ? parsed.data : {}),
      keys: ref ? { ...others, [id]: ref } : others,
    });
  }

  /**
   * The Live voice row (docs/live-voice.md): the picked live voice model and
   * each source's approval, never a key. Absent, or a row this build cannot
   * read, is no pick, so no call opens. A pick an earlier build saved on the
   * GPT-Live it offered reads as this build's GPT-Live, and the row keeps it
   * as saved, so that earlier build still finds its own pick
   * (docs/saved-data-compatibility.md, "A GPT-Live pick saved as 1.1").
   */
  getLiveVoice(): LiveVoiceSettings {
    const parsed = liveVoiceSettingsSchema.safeParse(this.get("live-voice"));
    if (!parsed.success) return DEFAULT_LIVE_VOICE;
    const { pick } = parsed.data;
    return pick?.source === "openai" && pick.model === EARLIER_GPT_LIVE_MODEL
      ? { ...parsed.data, pick: { source: "openai", model: GPT_LIVE_MODEL } }
      : parsed.data;
  }

  setLiveVoice(settings: LiveVoiceSettings): void {
    this.set("live-voice", settings);
  }

  /** The Secrets reference of the Gemini key kept for Live voice, when one is named. */
  getLiveVoiceKey(): string | undefined {
    return this.liveVoiceKeyIn("live-voice-key");
  }

  setLiveVoiceKey(ref: string | undefined): void {
    if (ref) this.set("live-voice-key", { ref });
    else this.remove("live-voice-key");
  }

  /** The Secrets reference of the OpenAI key kept for Live voice, when one is named. */
  getLiveVoiceOpenAiKey(): string | undefined {
    return this.liveVoiceKeyIn("live-voice-openai-key");
  }

  setLiveVoiceOpenAiKey(ref: string | undefined): void {
    if (ref) this.set("live-voice-openai-key", { ref });
    else this.remove("live-voice-openai-key");
  }

  private liveVoiceKeyIn(row: (typeof LIVE_VOICE_KEY_ROWS)[number]): string | undefined {
    const parsed = savedLiveVoiceKeySchema.safeParse(this.get(row));
    return parsed.success ? parsed.data.ref : undefined;
  }

  /**
   * Every reference the two key rows name, or undefined when either cannot
   * be read, so Secrets forgets no key it may name.
   */
  readLiveVoiceKeys(): string[] | undefined {
    const refs: string[] = [];
    for (const row of LIVE_VOICE_KEY_ROWS) {
      if (!this.has(row)) continue;
      const ref = this.liveVoiceKeyIn(row);
      if (!ref) return undefined;
      refs.push(ref);
    }
    return refs;
  }

  /**
   * How a call sounds (docs/live-voice/how-it-sounds.md), a row apart from
   * `live-voice`, which an older build reads strictly. Absent, or a row this
   * build cannot read, is Standard on every setting, the session each voice
   * opened before the row existed.
   */
  getLiveVoiceStyle(): LiveVoiceStyleSettings {
    const parsed = liveVoiceStyleSettingsSchema.safeParse(this.get("live-voice-style"));
    return parsed.success ? parsed.data : DEFAULT_LIVE_VOICE_STYLE;
  }

  setLiveVoiceStyle(style: LiveVoiceStyleSettings): void {
    this.set("live-voice-style", style);
  }

  /** The live voice models whose test call came back without speech or work, as `source/model`. */
  getLiveVoiceRefusals(): string[] {
    const parsed = z.array(z.string()).safeParse(this.get("live-voice-refusals"));
    return parsed.success ? parsed.data : [];
  }

  setLiveVoiceRefusals(refusals: string[]): void {
    this.set("live-voice-refusals", refusals);
  }

  /** The saved references as written, or undefined when the row cannot be read. */
  private savedDecisionKeys(): Record<string, unknown> | undefined {
    if (!this.has("decision-keys")) return {};
    const parsed = savedDecisionKeysSchema.safeParse(this.get("decision-keys"));
    return parsed.success ? parsed.data.keys : undefined;
  }

  private decisionsChanged(): void {
    for (const listener of this.decisionListeners) {
      try {
        listener();
      } catch {
        console.warn("[settings] decision observer failed");
      }
    }
  }

  /**
   * The captain's presentation choices (src/shared/preferences.ts). Held
   * here, not in the window, so they survive a relaunch with a fresh window
   * profile and are readable by anything but the renderer.
   */
  getAppearance(): Appearance {
    const parsed = appearanceSchema.safeParse(this.get("appearance"));
    let appearance = parsed.success ? parsed.data : DEFAULT_APPEARANCE;
    if (parsed.success && !this.has("wash-opacity-v2")) {
      // The old slider was a percentage of 78% opacity. The old default
      // (100) now follows the accepted 20% look; preserve other deliberate
      // strengths as their approximate visual opacity.
      const oldStrength = parsed.data.washStrength ?? 100;
      const converted = {
        ...parsed.data,
        washStrength: oldStrength === 100 ? 20 : Math.round(oldStrength * 0.78),
      };
      this.set("appearance", converted);
      this.set("wash-opacity-v2", true);
      appearance = converted;
    }
    if (!this.has("wash-default-zero-v1")) {
      if (appearance.washStrength === 20) {
        appearance = { ...appearance, washStrength: 0 };
        this.set("appearance", appearance);
      }
      this.set("wash-default-zero-v1", true);
    }
    // 0% left the window unreadable over a bright desktop; everyone at 0%
    // moves to the 40% default once, and a 0% chosen afterwards stays.
    if (!this.has("wash-default-forty-v1")) {
      if (appearance.washStrength === 0) {
        appearance = { ...appearance, washStrength: 40 };
        this.set("appearance", appearance);
      }
      this.set("wash-default-forty-v1", true);
    }
    // Short title is the crew labels' default: a look on Model moves to it
    // once, whether Model was chosen or never chosen, since an older build
    // saves both alike, and a Model chosen afterwards stays. The move saves
    // Short title in the row an older build reads too, so its later saves keep it.
    let labels = crewLabelsRow(this.get("crew-labels"));
    if (!this.has(CREW_LABELS_MOVED)) {
      if (crewLabelsOf({ ...appearance, ...labels }) === "model") {
        labels = { crewLabels: DEFAULT_CREW_LABELS };
        this.set("crew-labels", DEFAULT_CREW_LABELS);
      }
      this.set(CREW_LABELS_MOVED, true);
    }
    const maximize = cardMaximizeRowSchema.safeParse(this.get("card-maximize"));
    const language = languageRowSchema.safeParse(this.get("language"));
    const fonts = fontsRowSchema.safeParse(this.get("fonts"));
    const wrapped = usageWrappedRowSchema.safeParse(this.get("usage-wrapped"));
    const opened = usageWrappedOpenedRowSchema.safeParse(this.get("usage-wrapped-opened"));
    const ambient = ambientMusicRowSchema.safeParse(this.get("ambient-music"));
    const style = ambientStyleRowSchema.safeParse(this.get("ambient-style"));
    const own = ambientOwnRowSchema.safeParse(this.get("ambient-own-styles"));
    const color = colorThemeRowSchema.safeParse(this.get("color-theme"));
    const ownThemes = this.ownThemes();
    const size = joinSize(appearance.size, this.get("smaller-size"));
    return foldAmbientPause({
      ...DEFAULT_APPEARANCE,
      ...appearance,
      ...(size === undefined ? {} : { size }),
      ...(maximize.success
        ? { keepCardsMaximized: maximize.data.keep, cardsMaximized: maximize.data.maximized }
        : {}),
      ...(language.success ? { language: language.data.language } : {}),
      ...(fonts.success && Object.keys(fonts.data.fonts).length > 0
        ? { fonts: fonts.data.fonts }
        : {}),
      ...(ambient.data?.on && this.get("ambient-paused") === true ? { ambientPaused: true } : {}),
      ...(this.get("ambient-away-plays") === true ? { ambientPlaysWhenAway: true } : {}),
      ...crewGroupingRow(this.get("crew-grouping")),
      ...labels,
      ...(this.get("card-view") === "list" ? { cardView: "list" as const } : {}),
      ...(this.get("side-by-side-views") === false ? { sideBySideViews: false } : {}),
      ...(this.get("cards-room") === false ? { cardsRoom: false } : {}),
      ...(this.get("new-opens-cards") === false ? { newOpensCards: false } : {}),
      ...(this.get("chat-beside") === false ? { chatBesideWideCards: false } : {}),
      ...(this.get("choice-leaves-at-once") === false ? { choiceLeavesAtOnce: false } : {}),
      ...(this.get("card-back") === false ? { cardBack: false } : {}),
      ...(this.get("read-cards-aloud") === false ? { readCardsAloud: false } : {}),
      ...(this.get("build-contents") === false ? { buildContents: false } : {}),
      ...(this.get("crew-finishes-declared") === false ? { crewFinishesDeclared: false } : {}),
      ...(this.get("screen-steps") === false ? { screenSteps: false } : {}),
      ...(this.get("send-opens-conversation") === false ? { sendOpensConversation: false } : {}),
      ...(this.get("hats-line-height") === false ? { hatsLineHeight: false } : {}),
      ...(this.get("cursorless-card-cursor") === false ? { cursorlessCardCursor: false } : {}),
      ...(this.get("fast-path-presses") === false ? { fastPathPresses: false } : {}),
      ...(this.get("window-title-names-view") === false ? { windowTitleNamesView: false } : {}),
      ...(this.get("next-tab-follows-view") === false ? { nextTabFollowsView: false } : {}),
      ...(this.get("computer-links") === false ? { computerLinks: false } : {}),
      ...(this.get("zen-mode-offered") === false ? { zenOffered: false } : {}),
      ...(this.get("zen-mode") === true ? { zen: true } : {}),
      ...(this.get("magazine-columns") === false ? { magazineColumns: false } : {}),
      ...(this.get("card-mini-map") === false ? { cardMiniMap: false } : {}),
      ...(this.get("card-mini-map-widens") === false ? { cardMiniMapWidens: false } : {}),
      ...(this.get("task-key-names") === true ? { taskKeyNames: true } : {}),
      ...(this.get("private-details-shown") === true ? { privateDetailsShown: true } : {}),
      ...(this.get("tradeoff-chart") === "radar" ? { tradeoffChart: "radar" as const } : {}),
      ...(ambient.success
        ? { ambientMusic: ambient.data.on, ambientVolume: ambient.data.volume }
        : {}),
      ...(style.success ? { ambientStyle: style.data.style } : {}),
      ...(wrapped.success ? { usageWrapped: wrapped.data.choices } : {}),
      ...(opened.success ? { usageWrappedOpened: opened.data.on } : {}),
      ...(own.success && own.data.styles.length > 0 ? { ambientOwnStyles: own.data.styles } : {}),
      ...(ownThemes.length > 0 ? { ownColorThemes: ownThemes } : {}),
      // An older build that switched Dark or Light left the theme on the other base: the base wins.
      ...(color.success && color.data.base === appearance.theme
        ? { colorTheme: color.data.theme }
        : {}),
    });
  }

  /**
   * Saves the look. Keep cards maximized and whether cards are maximized go
   * to their own row (`card-maximize`), so the `appearance` row stays one an
   * older build parses (docs/saved-data-compatibility.md); a look without
   * them keeps the saved ones. The language goes to its own row too
   * (`language`), and a look without it follows the computer again: the
   * window always writes the whole look, so a missing language is the
   * captain's choice to follow the computer. The fonts go to their own row
   * (`fonts`) the same way, and a look without them takes Infinitary's own.
   * The ambient music's switch and volume go to their own row
   * (`ambient-music`), and a look without them keeps the saved ones; its
   * style goes to `ambient-style` the same way. Keep playing while away is
   * `ambient-away-plays`, kept only while on, and grouping the crew by
   * project or not at all is `crew-grouping`, kept only while chosen; an
   * older build reads anything but project there as by computer. Crew labels showing
   * a task's key or short title are `crew-labels`, kept only while chosen,
   * and the look keeps `showCrewModelNames` false for Off and true for every
   * other choice, which an older build reads (`crewLabelsOf`), as the list view is
   * `card-view`, side-by-side views are `side-by-side-views`, kept only
   * while off, as more room for cards is `cards-room`, "N new" opening cards is `new-opens-cards`,
   * a maximized card's chat beside it `chat-beside`, a choice
   * leaving at once `choice-leaves-at-once`, going back to the last card
   * used `card-back`, Read aloud on cards `read-cards-aloud`, the list
   * of what a build
   * adds `build-contents`, the app finishing what a crewmate declared
   * `crew-finishes-declared`, the screen steps tag and command
   * `screen-steps`, a sent message opening the conversation
   * `send-opens-conversation` and the line height for Cursorless hats
   * `hats-line-height`, the card cursor under Cursorless
   * `cursorless-card-cursor`, the window title naming the view
   * `window-title-names-view`, Next tab following the view
   * `next-tab-follows-view`, computers' short names as links in cards
   * `computer-links`, two columns on wide cards `magazine-columns`, the
   * card mini-map `card-mini-map`, a wide card growing for it
   * `card-mini-map-widens`, task
   * keys as project names `task-key-names` and personal details drawn in
   * the open `private-details-shown`, kept only while on, and drawing
   * tradeoff tables as the plane and radar is `tradeoff-chart`, kept only
   * while chosen, a row an older build never reads. A look saved paused, by this
   * build's read of the old `ambient-paused` row or by an older view, is
   * saved off and the row removed (`foldAmbientPause`). The person's own
   * styles and color themes are never saved here: they are the one list every
   * window shows, and `setOwnList` alone writes it, so a look carrying an older
   * copy of it changes nothing. The color theme goes to `color-theme` with
   * its base, and a look without one removes the row, as the language does:
   * picking Dark or Light is a look with no color theme. The
   * Wrapped view's options go to `usage-wrapped` and the day it last opened
   * to `usage-wrapped-opened`, and a look without them, such as an older
   * view's, keeps the saved ones. A size below 100 goes to `smaller-size`
   * and the `appearance` row keeps 100, which an older build reads; any
   * other size removes that row.
   */
  setAppearance(appearance: Appearance): void {
    const {
      language: _saved,
      fonts: _savedFonts,
      colorTheme: _savedColorTheme,
      ...was
    } = this.getAppearance();
    const {
      keepCardsMaximized,
      cardsMaximized,
      language,
      fonts,
      ambientMusic,
      ambientPaused: _paused,
      ambientPlaysWhenAway,
      ambientVolume,
      ambientStyle,
      ambientOwnStyles: _ownStyles,
      colorTheme,
      ownColorThemes: _ownThemes,
      crewGrouping,
      crewLabels: _crewLabels,
      cardView,
      sideBySideViews,
      cardsRoom,
      newOpensCards,
      chatBesideWideCards,
      choiceLeavesAtOnce,
      cardBack,
      readCardsAloud,
      buildContents,
      crewFinishesDeclared,
      screenSteps,
      sendOpensConversation,
      hatsLineHeight,
      cursorlessCardCursor,
      fastPathPresses,
      windowTitleNamesView,
      nextTabFollowsView,
      computerLinks,
      zenOffered,
      zen,
      magazineColumns,
      cardMiniMap,
      cardMiniMapWidens,
      taskKeyNames,
      privateDetailsShown,
      tradeoffChart,
      usageWrapped,
      usageWrappedOpened,
      size: chosenSize,
      ...rest
    } = foldAmbientPause({
      ...was,
      ...appearance,
    });
    const size = splitSize(chosenSize);
    const labels = crewLabelsOf({ ...was, ...appearance });
    const look = {
      ...rest,
      showCrewModelNames: labels !== "off",
      ...(size.look === undefined ? {} : { size: size.look }),
    };
    if (ambientMusic !== undefined || ambientVolume !== undefined)
      this.set("ambient-music", {
        on: ambientMusic ?? false,
        volume: ambientVolume ?? DEFAULT_AMBIENT_VOLUME,
      });
    if (ambientStyle !== undefined) this.set("ambient-style", { style: ambientStyle });
    if (usageWrapped !== undefined) this.set("usage-wrapped", { choices: usageWrapped });
    if (usageWrappedOpened !== undefined)
      this.set("usage-wrapped-opened", { on: usageWrappedOpened });
    this.remove("ambient-paused");
    if (ambientPlaysWhenAway) this.set("ambient-away-plays", true);
    else this.remove("ambient-away-plays");
    if (crewGrouping === "project" || crewGrouping === "none")
      this.set("crew-grouping", crewGrouping);
    else this.remove("crew-grouping");
    if (labels === "key" || labels === "short") this.set("crew-labels", labels);
    else this.remove("crew-labels");
    if (cardView === "list") this.set("card-view", "list");
    else this.remove("card-view");
    if (sideBySideViews === false) this.set("side-by-side-views", false);
    else this.remove("side-by-side-views");
    if (cardsRoom === false) this.set("cards-room", false);
    else this.remove("cards-room");
    if (newOpensCards === false) this.set("new-opens-cards", false);
    else this.remove("new-opens-cards");
    if (chatBesideWideCards === false) this.set("chat-beside", false);
    else this.remove("chat-beside");
    if (choiceLeavesAtOnce === false) this.set("choice-leaves-at-once", false);
    else this.remove("choice-leaves-at-once");
    if (cardBack === false) this.set("card-back", false);
    else this.remove("card-back");
    if (readCardsAloud === false) this.set("read-cards-aloud", false);
    else this.remove("read-cards-aloud");
    if (buildContents === false) this.set("build-contents", false);
    else this.remove("build-contents");
    if (crewFinishesDeclared === false) this.set("crew-finishes-declared", false);
    else this.remove("crew-finishes-declared");
    if (screenSteps === false) this.set("screen-steps", false);
    else this.remove("screen-steps");
    if (sendOpensConversation === false) this.set("send-opens-conversation", false);
    else this.remove("send-opens-conversation");
    if (hatsLineHeight === false) this.set("hats-line-height", false);
    else this.remove("hats-line-height");
    if (cursorlessCardCursor === false) this.set("cursorless-card-cursor", false);
    else this.remove("cursorless-card-cursor");
    if (fastPathPresses === false) this.set("fast-path-presses", false);
    else this.remove("fast-path-presses");
    if (windowTitleNamesView === false) this.set("window-title-names-view", false);
    else this.remove("window-title-names-view");
    if (nextTabFollowsView === false) this.set("next-tab-follows-view", false);
    else this.remove("next-tab-follows-view");
    if (computerLinks === false) this.set("computer-links", false);
    else this.remove("computer-links");
    if (zenOffered === false) this.set("zen-mode-offered", false);
    else this.remove("zen-mode-offered");
    // Off means no Zen however it was left, so a window never opens in a mode it cannot leave.
    if (zen === true && zenOffered !== false) this.set("zen-mode", true);
    else this.remove("zen-mode");
    if (magazineColumns === false) this.set("magazine-columns", false);
    else this.remove("magazine-columns");
    if (cardMiniMap === false) this.set("card-mini-map", false);
    else this.remove("card-mini-map");
    if (cardMiniMapWidens === false) this.set("card-mini-map-widens", false);
    else this.remove("card-mini-map-widens");
    if (taskKeyNames === true) this.set("task-key-names", true);
    else this.remove("task-key-names");
    if (privateDetailsShown) this.set("private-details-shown", true);
    else this.remove("private-details-shown");
    if (tradeoffChart === "radar") this.set("tradeoff-chart", "radar");
    else this.remove("tradeoff-chart");
    if (colorTheme === undefined) this.remove("color-theme");
    else this.set("color-theme", { theme: colorTheme, base: look.theme });
    if (language === undefined) this.remove("language");
    else this.set("language", { language });
    if (fonts === undefined || Object.keys(fonts).length === 0) this.remove("fonts");
    else this.set("fonts", { fonts });
    if (size.below === undefined) this.remove("smaller-size");
    else this.set("smaller-size", size.below);
    this.set("appearance", look);
    this.set("wash-opacity-v2", true);
    if (keepCardsMaximized !== undefined || cardsMaximized !== undefined)
      this.set("card-maximize", {
        keep: keepCardsMaximized ?? false,
        maximized: cardsMaximized ?? false,
      });
  }

  /**
   * The person's own styles and color themes, the one list every window shows
   * (docs/themes.md, "Your own themes"), from the rows an older build keeps in
   * its look, so a build from before the list still reads them as its own. A
   * row that cannot be read is none.
   */
  getOwnList(): OwnList {
    const styles = ambientOwnRowSchema.safeParse(this.get("ambient-own-styles"));
    return { styles: styles.success ? styles.data.styles : [], themes: this.ownThemes() };
  }

  private ownThemes(): SavedOwnTheme[] {
    const themes = ownColorThemesRowSchema.safeParse(this.get("own-color-themes"));
    if (!themes.success) return [];
    const looks = ownThemeLooksRowSchema.safeParse(this.get("own-theme-looks"));
    return joinLooks(themes.data.themes, looks.success ? looks.data.looks : {});
  }

  /** Saves either half given; an empty half removes its row. */
  setOwnList(change: OwnListChange): OwnList {
    if (change.styles !== undefined) {
      if (change.styles.length === 0) this.remove("ambient-own-styles");
      else this.set("ambient-own-styles", { styles: change.styles });
    }
    if (change.themes !== undefined) {
      const { themes, looks } = splitLooks(change.themes);
      if (change.themes.length === 0) this.remove("own-color-themes");
      else this.set("own-color-themes", { themes });
      if (Object.keys(looks).length === 0) this.remove("own-theme-looks");
      else this.set("own-theme-looks", { looks });
    }
    return this.getOwnList();
  }

  /**
   * The rails' layout: the `layout` row, with the arrangement and the last
   * More pick from a row of their own (`panel-arrangement`), so an older
   * build, which reads `layout` strictly, still parses it and keeps the
   * collapse choices (docs/saved-data-compatibility.md).
   */
  getLayout(): Layout {
    const parsed = layoutSchema.safeParse(this.get("layout"));
    const {
      arrangement: _row,
      morePick: _pick,
      panelProjects: _projects,
      ...layout
    } = parsed.success ? parsed.data : DEFAULT_LAYOUT;
    const projects = panelProjectsRowSchema.safeParse(this.get("panel-projects"));
    const withProjects: Layout = projects.success
      ? { ...layout, panelProjects: projects.data.panels }
      : layout;
    const arranged = panelArrangementRowSchema.safeParse(this.get("panel-arrangement"));
    if (!arranged.success) return withProjects;
    return {
      ...withProjects,
      arrangement: arranged.data.arrangement,
      ...(arranged.data.morePick ? { morePick: arranged.data.morePick } : {}),
    };
  }

  /**
   * Saves the layout. One without an arrangement keeps the saved
   * arrangement and More pick; one with an arrangement saves both as given.
   * Each panel's projects follow the same rule: a layout without them keeps
   * the saved ones, and an empty record removes the row.
   */
  setLayout(layout: Layout): void {
    const { arrangement, morePick, panelProjects, ...rest } = layout;
    this.set("layout", rest);
    if (arrangement)
      this.set("panel-arrangement", { arrangement, ...(morePick ? { morePick } : {}) });
    if (panelProjects === undefined) return;
    if (Object.keys(panelProjects).length === 0) this.remove("panel-projects");
    else this.set("panel-projects", { panels: panelProjects });
  }

  /**
   * The host-owned switch over the captain's own panels (Step 5). Absent
   * (every install before Step 5) means on, which is what the app did.
   */
  getPersonalPanels(): PersonalPanels {
    const parsed = personalPanelsSchema.safeParse(this.get("panels"));
    return parsed.success ? parsed.data : DEFAULT_PERSONAL_PANELS;
  }

  setPersonalPanels(panels: PersonalPanels): void {
    this.set("panels", panels);
  }

  /** The panels the captain has pressed in (`PanelPresses`); a row that cannot be read holds none. */
  getPressedPanels(): string[] {
    const parsed = pressedPanelsRowSchema.safeParse(this.get("pressed-panels"));
    return parsed.success ? parsed.data.panels : [];
  }

  setPressedPanels(panels: readonly string[]): void {
    if (panels.length === 0) this.remove("pressed-panels");
    else this.set("pressed-panels", { panels: [...panels] });
  }

  /**
   * The keys a person changed on this Mac (docs/keyboard.md, "Changing
   * keys"). Absent is nothing changed; a row that cannot be read is the
   * catalog's keys, said so, and stays as it was until the next change.
   */
  getKeymap(): SavedKeymapRead {
    return readSavedKeymap(this.has("keyboard") ? (this.get("keyboard") ?? null) : undefined);
  }

  setKeymap(keymap: SavedKeymap): void {
    this.set("keyboard", keymap);
  }

  /**
   * A missing row is a fresh install (Diagnostics on). A row that is
   * there but unreadable could have been someone's "off", so it reads as
   * off rather than as the default.
   */
  getSharing(): Sharing {
    const raw = this.get("sharing");
    if (raw === undefined && !this.has("sharing")) return DEFAULT_SHARING;
    const parsed = sharingSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    return { ...DEFAULT_SHARING, diagnostics: { ...DEFAULT_SHARING.diagnostics, enabled: false } };
  }

  setSharing(sharing: Sharing): void {
    this.set("sharing", sharing);
  }

  /** The dev-only local seat's row (roadmap 1.7); a packaged build never reads it. */
  getLocalOrchestrator(): LocalOrchestratorSetting {
    const parsed = localOrchestratorSettingSchema.safeParse(this.get("local-orchestrator"));
    return parsed.success ? parsed.data : DEFAULT_LOCAL_ORCHESTRATOR_SETTING;
  }

  setLocalOrchestrator(setting: LocalOrchestratorSetting): void {
    this.set("local-orchestrator", setting);
  }

  /**
   * The launch marker safe mode is decided from (Step 5, `personal/
   * safeMode.ts`): a row written at boot and cleared once the app has been
   * up long enough to call the launch good, or on a clean quit. A launch
   * that finds the previous one still pending is counting a crash.
   */
  getLaunchRecord(): LaunchRecord {
    const parsed = launchRecordSchema.safeParse(this.get("launch"));
    return parsed.success ? parsed.data : { pending: false, earlyCrashes: 0 };
  }

  setLaunchRecord(record: LaunchRecord): void {
    this.set("launch", record);
  }

  /**
   * Which app version this profile last ran (docs/release-notes.md "Version
   * tracking"). A missing or unreadable row has no known baseline; nothing is
   * inferred from it.
   */
  getReleaseTracking(): ReleaseTrackingRecord {
    const parsed = releaseTrackingSchema.safeParse(this.get("release-tracking"));
    return parsed.success ? parsed.data : UNKNOWN_RELEASE_TRACKING;
  }

  setReleaseTracking(record: ReleaseTrackingRecord): void {
    this.set("release-tracking", releaseTrackingSchema.parse(record));
  }

  /**
   * The first-launch record (docs/first-launch.md): when the host welcomed
   * the captain and when their first turn was accepted, plus durable welcome
   * eligibility/identity. New welcomedAt means committed creation; legacy
   * values mean wake scheduling. The gate remains derived from serving facts.
   */
  getFirstRun(): FirstRunRecord {
    const parsed = firstRunRecordSchema.safeParse(this.get("first-run"));
    return parsed.success ? parsed.data : EMPTY_FIRST_RUN;
  }

  setFirstRun(record: FirstRunRecord): void {
    this.set("first-run", record);
  }

  /** Move the old choices out of the record before it can travel to another computer. */
  async openDictation(userData: string): Promise<ComputerDictation> {
    const choice = dictationSettingsSchema.safeParse(this.get("dictation"));
    const primed = this.getFlag("voice-mic-primed");
    const local = await ComputerDictation.open(
      userData,
      this.dictationKey,
      choice.success || primed
        ? {
            choice: choice.success ? choice.data : { ...DEFAULT_DICTATION, key: this.dictationKey },
            primed,
          }
        : undefined,
    );
    if (this.has("dictation")) this.remove("dictation");
    if (this.has("flag:voice-mic-primed")) this.remove("flag:voice-mic-primed");
    return local;
  }

  /**
   * Settings → Keyboard's Cursorless group; a row this build cannot read is the
   * shipped defaults, on. Hat stability, and the empty-box hats' switch and
   * answers, are kept in rows of their own, so a build from before them still
   * reads the hats row it strictly knows, and a row written without them, as a
   * view from before them writes one, keeps the saved ones.
   */
  getHats(): HatsSettings {
    const parsed = hatsSettingsSchema.safeParse(this.get("hats"));
    const stability = hatStabilityRowSchema.safeParse(this.get("hats-stability"));
    const emptyBoxes = hatsEmptyBoxesRowSchema.safeParse(this.get("hats-empty-boxes"));
    return {
      ...(parsed.success ? parsed.data : DEFAULT_HATS),
      ...(stability.success ? { stability: stability.data.stability } : {}),
      ...(emptyBoxes.success ? emptyBoxes.data : {}),
    };
  }

  setHats(setting: HatsSettings): void {
    const { stability, emptyBoxes, noHintBox, hatWrites, ...row } = setting;
    this.set("hats", row);
    if (stability !== undefined) this.set("hats-stability", { stability });
    const answers = Object.fromEntries(
      Object.entries({ emptyBoxes, noHintBox, hatWrites }).filter(
        ([, value]) => value !== undefined,
      ),
    );
    if (Object.keys(answers).length === 0) return;
    const saved = hatsEmptyBoxesRowSchema.safeParse(this.get("hats-empty-boxes"));
    this.set("hats-empty-boxes", { ...(saved.success ? saved.data : {}), ...answers });
  }

  /** Whether Cursorless commands type at the cursor in an input box: on unless the row says off. */
  getTypeAtCursor(): boolean {
    return this.get("type-at-cursor") !== false;
  }

  /** Written only while off, so a profile that never turned it off has no row for an older build to meet. */
  setTypeAtCursor(on: boolean): void {
    if (on) this.remove("type-at-cursor");
    else this.set("type-at-cursor", false);
  }

  /** The Cheatsheet panel switch, a row of its own beside `hats`; a row this build cannot read is on. */
  getCursorlessCheatsheet(): CheatsheetSettings {
    const parsed = cheatsheetSettingsSchema.safeParse(this.get("cursorlessCheatsheet"));
    return parsed.success ? parsed.data : { ...DEFAULT_CHEATSHEET };
  }

  setCursorlessCheatsheet(setting: CheatsheetSettings): void {
    this.set("cursorlessCheatsheet", setting);
  }

  /** The Cursorless cheatsheet page's address, a row of its own; a row this build cannot read has no page. */
  getCursorlessCheatsheetPage(): CheatsheetPage {
    const parsed = cheatsheetPageSchema.safeParse(this.get("cursorlessCheatsheetPage"));
    return parsed.success ? { address: parsed.data.address } : { ...DEFAULT_CHEATSHEET_PAGE };
  }

  setCursorlessCheatsheetPage(setting: CheatsheetPage): void {
    this.set("cursorlessCheatsheetPage", { address: setting.address });
  }

  /** Cursorless's word separators, a row of its own beside `hats`; a row this build cannot read is VS Code's default. */
  getCursorlessEngine(): CursorlessEngineSettings {
    const parsed = cursorlessEngineSchema.safeParse(this.get("cursorlessEngine"));
    return parsed.success ? parsed.data : { ...DEFAULT_CURSORLESS_ENGINE };
  }

  setCursorlessEngine(setting: CursorlessEngineSettings): void {
    this.set("cursorlessEngine", setting);
  }

  /** Settings → Keyboard → Line enders; a row this build cannot read is the shipped words, on. */
  getLineEnders(): LineEnderSettings {
    const parsed = lineEnderSettingsSchema.safeParse(this.get("lineEnders"));
    return parsed.success ? parsed.data : { ...DEFAULT_LINE_ENDERS };
  }

  setLineEnders(setting: LineEnderSettings): void {
    this.set("lineEnders", setting);
  }

  /** The switch for saying a card's button; a row this build cannot read is on. */
  getCardButtonWords(): CardButtonWordsSettings {
    const parsed = cardButtonWordsSettingsSchema.safeParse(this.get("cardButtonWords"));
    return parsed.success ? parsed.data : { ...DEFAULT_CARD_BUTTON_WORDS };
  }

  setCardButtonWords(setting: CardButtonWordsSettings): void {
    this.set("cardButtonWords", setting);
  }

  getRunbookStates(): Record<string, boolean> {
    const parsed = runbookStateSchema.safeParse(this.get("runbooks"));
    if (!parsed.success) return {};
    // Batched pull requests was saved as `queue` before its id became `batches`: the choice carries.
    const { queue, ...states } = parsed.data;
    return queue === undefined || states.batches !== undefined
      ? states
      : { ...states, batches: queue };
  }

  setRunbookStates(states: Record<string, boolean>): void {
    this.set("runbooks", runbookStateSchema.parse(states));
  }

  /** Global instructions and skills for new crewmate sessions, off by default. */
  getPersonalResourcesEnabled(): boolean {
    return this.get("personal-resources") === true;
  }

  setPersonalResourcesEnabled(enabled: boolean): void {
    this.set("personal-resources", enabled);
  }

  /**
   * The person's Crew actions pick (Settings → General; docs/managed-policy.md,
   * "Approval modes"), Full access until they pick another. A value this
   * build does not offer reads as Full access; the administrator's policy
   * decides whether the crew runs in it.
   */
  getCrewApprovalMode(): ApprovalMode {
    const parsed = approvalModeSchema.safeParse(this.get("crew-approval-mode"));
    return parsed.success ? parsed.data : DEFAULT_APPROVAL_MODE;
  }

  setCrewApprovalMode(mode: ApprovalMode): void {
    this.set("crew-approval-mode", approvalModeSchema.parse(mode));
  }

  /**
   * The person's hooks for crew work (docs/hooks.md): off with none approved
   * until they turn Hooks on. Each entry is read on its own, so one this
   * build cannot read is left out, and never runs. An approval with `args`,
   * or turned on without them, is saved under `withArgs`, which a build that
   * reads no `args` leaves out: it would run the command alone.
   */
  getHooks(): SavedHooks {
    const parsed = savedHooksSchema.safeParse(this.get("crew-hooks"));
    if (!parsed.success) return { enabled: false, approved: [], written: [] };
    return {
      enabled: parsed.data.enabled,
      approved: parsed.data.approved.flatMap((entry) => {
        const { withArgs } = (entry ?? {}) as { withArgs?: unknown };
        const hook = approvedHookSchema.safeParse(withArgs ?? entry);
        return hook.success ? [hook.data] : [];
      }),
      written: parsed.data.written.flatMap((entry) => {
        const hook = writtenHookSchema.safeParse(entry);
        return hook.success ? [hook.data] : [];
      }),
      ...(parsed.data.fieldsRead ? { fieldsRead: true } : {}),
      ...(parsed.data.fieldsUnread ? { fieldsUnread: parsed.data.fieldsUnread } : {}),
    };
  }

  setHooks(hooks: SavedHooks): void {
    this.set("crew-hooks", {
      ...hooks,
      approved: hooks.approved.map((hook) =>
        hook.args || hook.fieldMissed ? { withArgs: hook } : hook,
      ),
    });
  }

  /**
   * Where long conversations summarize (Settings → Intelligence; INF-6693),
   * Automatic until the person picks another point. A value this build does
   * not offer reads as Automatic.
   */
  getSummaryPoint(): SummaryPoint {
    const parsed = summaryPointSchema.safeParse(this.get("summary-point"));
    return parsed.success ? parsed.data : DEFAULT_SUMMARY_POINT;
  }

  setSummaryPoint(point: SummaryPoint): void {
    this.set("summary-point", summaryPointSchema.parse(point));
  }

  /**
   * The Image generation list's switches (Settings → Intelligence;
   * docs/image-generation.md), the one writer of the choice under the key
   * `image-generation`: a row never switched is absent, which reads as on.
   * A saved value this build cannot read reads as none switched.
   */
  getImageGeneration(): ImageGenerationChoice {
    const parsed = savedImageGenerationSchema.safeParse(this.get("image-generation"));
    const saved = parsed.success ? parsed.data : {};
    return {
      ...(saved.codex !== undefined ? { codex: saved.codex } : {}),
      ...(saved.grok !== undefined ? { grok: saved.grok } : {}),
    };
  }

  setImageGenerationRow(row: ImageGenerationRow, allowed: boolean): ImageGenerationChoice {
    const parsed = savedImageGenerationSchema.safeParse(this.get("image-generation"));
    this.set("image-generation", { ...(parsed.success ? parsed.data : {}), [row]: allowed });
    return this.getImageGeneration();
  }

  /**
   * The Video generation list's switch and model (Settings → Intelligence;
   * docs/video-generation.md), the one writer of the choice under the key
   * `video-generation`: what was never set is absent, which reads as on and
   * the full model.
   */
  getVideoGeneration(): VideoGenerationChoice {
    const parsed = savedVideoGenerationSchema.safeParse(this.get("video-generation"));
    const saved = parsed.success ? parsed.data : {};
    return {
      ...(saved.grok !== undefined ? { grok: saved.grok } : {}),
      ...(saved.model !== undefined ? { model: saved.model } : {}),
    };
  }

  setVideoGeneration(change: VideoGenerationChoice): VideoGenerationChoice {
    const saved = z.looseObject({}).safeParse(this.get("video-generation"));
    this.set("video-generation", { ...(saved.success ? saved.data : {}), ...change });
    return this.getVideoGeneration();
  }

  /**
   * The Web search list's switches (Settings → Intelligence; docs/web-search.md),
   * the one writer of the choice: a row never switched is absent, which reads
   * as allowed. A saved value this build cannot read reads as none switched.
   */
  getWebSearch(): WebSearchChoice {
    const { codex, claude, exa } = this.savedWebSearch();
    const switches: WebSearchChoice = {
      ...(codex === undefined ? {} : { codex }),
      ...(claude === undefined ? {} : { claude }),
      ...(exa === undefined ? {} : { exa }),
    };
    const known = this.knownServices();
    for (const each of known) if (each.allowed === false) switches[each.service] = false;
    return known.length ? { ...switches, added: known.map((each) => each.service) } : switches;
  }

  /** A service's switch is kept beside its key, and only while it is added. */
  setWebSearchRow(row: WebSearchRow, allowed: boolean): WebSearchChoice {
    if (isSearchService(row)) {
      const saved = this.savedServices();
      if (saved?.some((each) => readService(each)?.service === row))
        this.setServices(
          saved.map((each) => {
            const read = readService(each);
            if (read?.service !== row) return each;
            const { allowed: _was, ...rest } = read;
            return allowed ? rest : { ...rest, allowed: false as const };
          }),
        );
    } else {
      this.set(
        "web-search",
        savedWebSearchSchema.parse({ ...this.savedWebSearch(), [row]: allowed }),
      );
    }
    return this.getWebSearch();
  }

  /**
   * The services this build can search with, in the order added, each with
   * the reference of its key's hidden entry in Secrets (never the key) and
   * whether the service last refused that key.
   */
  getWebSearchKeys(): SavedSearchService[] {
    return this.knownServices().map(({ service, ref, refused }) => ({
      service,
      ref,
      ...(refused ? { refused } : {}),
    }));
  }

  /**
   * Adds a service after the others with its key's Secrets reference,
   * starting allowed; a service added again keeps its place and takes the
   * new reference. Answers the reference it replaced, for its caller to forget.
   */
  addWebSearchService(service: SearchService, ref: string): string | undefined {
    const saved = this.savedServices() ?? [];
    const replaced = this.knownServices().find((each) => each.service === service)?.ref;
    this.setServices(
      replaced
        ? saved.map((each) => (readService(each)?.ref === replaced ? { service, ref } : each))
        : [...saved, { service, ref }],
    );
    return replaced === ref ? undefined : replaced;
  }

  /** Removes a service and its switch; answers its key's reference, for its caller to forget. */
  removeWebSearchService(service: SearchService): string | undefined {
    const saved = this.savedServices() ?? [];
    const removed = this.knownServices().find((each) => each.service === service);
    if (!removed) return undefined;
    this.setServices(saved.filter((each) => readService(each)?.service !== service));
    return removed.ref;
  }

  /** Records whether a service refused the key under `ref`; a key replaced since is left alone. */
  markWebSearchKey(service: SearchService, ref: string, refused: boolean): void {
    const saved = this.savedServices() ?? [];
    const at = this.knownServices().find((each) => each.service === service && each.ref === ref);
    if (!at || (at.refused === true) === refused) return;
    this.setServices(
      saved.map((each) => {
        const read = readService(each);
        if (read?.service !== service || read.ref !== ref) return each;
        const { refused: _was, ...rest } = read;
        return refused ? { ...rest, refused: true as const } : rest;
      }),
    );
  }

  /**
   * Every saved service's key reference, a newer build's services included,
   * or undefined when the saved value or any entry in it cannot be read, so
   * Secrets forgets no key it may name.
   */
  readWebSearchKeys(): { service: string; ref: string }[] | undefined {
    const read = this.savedServices()?.map(readService);
    return read?.every((each) => each !== undefined) ? read : undefined;
  }

  /** The plan rows' and Exa Free's switches; a value this build cannot read reads as none switched. */
  private savedWebSearch(): SavedWebSearch {
    const parsed = savedWebSearchSchema.safeParse(this.get("web-search"));
    return parsed.success ? parsed.data : {};
  }

  /** The saved entries as written, or undefined when the list cannot be read. */
  private savedServices(): unknown[] | undefined {
    if (!this.has("web-search-services")) return [];
    const parsed = savedServicesSchema.safeParse(this.get("web-search-services"));
    return parsed.success ? parsed.data.services : undefined;
  }

  /** The saved services this build can search with, each once, in the order added. */
  private knownServices(): (SavedService & { service: SearchService })[] {
    const seen = new Set<string>();
    return (this.savedServices() ?? [])
      .map(readService)
      .filter(
        (each): each is SavedService & { service: SearchService } =>
          each !== undefined &&
          searchServiceSchema.safeParse(each.service).success &&
          !seen.has(each.service) &&
          Boolean(seen.add(each.service)),
      );
  }

  /**
   * Writes the services, keeping the row's other fields as read. A value it
   * cannot read is never written over, since it may name keys in Secrets.
   */
  private setServices(services: unknown[]): void {
    const parsed = savedServicesSchema.safeParse(this.get("web-search-services"));
    if (this.has("web-search-services") && !parsed.success)
      throw new Error("The saved web search services cannot be read.");
    this.set(
      "web-search-services",
      savedServicesSchema.parse({ ...(parsed.success ? parsed.data : {}), services }),
    );
  }

  /**
   * How long a closed task's working files stay after its close (Settings →
   * General; docs/task-retention.md, "Keeping working files longer"): a
   * week until the person picks a longer time. A value this build does not
   * offer reads as a week, the rule it had before.
   */
  getKeptFilesLength(): KeptFilesLength {
    const parsed = keptFilesLengthSchema.safeParse(this.get("kept-files-length"));
    return parsed.success ? parsed.data : DEFAULT_KEPT_FILES_LENGTH;
  }

  setKeptFilesLength(length: KeptFilesLength): void {
    this.set("kept-files-length", keptFilesLengthSchema.parse(length));
  }

  /**
   * When the person last removed every kept working file, by Remove or a
   * purge, on this computer's clock: a computer that runs work deletes what
   * it kept before then (`kept-files-there.md`); undefined before the first.
   */
  getKeptFilesRemovedAt(): number | undefined {
    const parsed = z.number().safeParse(this.get("kept-files-removed-at"));
    return parsed.success ? parsed.data : undefined;
  }

  setKeptFilesRemovedAt(at: number): void {
    this.set("kept-files-removed-at", at);
  }

  /**
   * When the last finished pass over earlier versions' crew status report
   * files began (`CrewReportFiles`): it judged every one written by then.
   */
  getCrewReportsJudgedAt(): number | undefined {
    const parsed = z.number().safeParse(this.get("crew-reports-judged-at"));
    return parsed.success ? parsed.data : undefined;
  }

  setCrewReportsJudgedAt(at: number): void {
    this.set("crew-reports-judged-at", at);
  }

  /**
   * The purged tasks whose folder a session the purge let go of may still
   * write into (`PurgedFolderHolds`). Each entry is read on its own, and only
   * a task id that names a folder inside `crewmates/` counts, since a start
   * removes each one's folder.
   */
  getPurgedTaskFolders(): string[] {
    const saved = this.get("purged-task-folders");
    if (!Array.isArray(saved)) return [];
    return saved.filter((entry): entry is string => placedTaskIdSchema.safeParse(entry).success);
  }

  setPurgedTaskFolders(taskIds: readonly string[]): void {
    if (taskIds.length === 0) this.remove("purged-task-folders");
    else this.set("purged-task-folders", taskIds);
  }

  /**
   * Each computer's last answer about the working files it keeps, by device
   * id, so the row and a shorter choice's count still name them after a
   * restart before that computer answers again (`kept-files-there.md`).
   */
  getKeptFilesThere(): Record<string, KeptFilesThere[]> {
    const parsed = z
      .record(z.string(), z.array(keptFilesThereSchema))
      .safeParse(this.get("kept-files-there"));
    return parsed.success ? parsed.data : {};
  }

  setKeptFilesThere(held: Record<string, readonly KeptFilesThere[]>): void {
    this.set("kept-files-there", held);
  }

  /**
   * The home's personal set as it last read it: its fingerprint and since
   * when it has had it (docs/personal-resources.md, "One set, kept on each
   * computer"); undefined before the first read.
   */
  getPersonalVersion(): { version: string; since: number } | undefined {
    const parsed = personalSeenSchema.safeParse(this.get("personal-version"));
    return parsed.success ? parsed.data : undefined;
  }

  setPersonalVersion(seen: { version: string; since: number }): void {
    this.set("personal-version", personalSeenSchema.parse(seen));
  }

  /**
   * The app's own cost limit (docs/usage.md, "The cost limit"): the limit a
   * task follows when neither it nor its project sets one, $50 until the
   * captain changes it.
   */
  getTaskCostLimit(): CostLimit {
    const parsed = costLimitSchema.safeParse(this.get("task-cost-limit"));
    return parsed.success ? parsed.data : DEFAULT_COST_LIMIT;
  }

  setTaskCostLimit(limit: CostLimit): void {
    this.set("task-cost-limit", costLimitSchema.parse(limit));
  }

  /** Whether a limit a newer reading shows has reset restarts the work it stopped (`earlyResets`): default on. */
  getEarlyReset(): boolean {
    return this.get("early-reset") !== false;
  }

  setEarlyReset(enabled: boolean): void {
    this.set("early-reset", enabled);
  }

  /** Whether the first mate hears of work a crew stopped, or it parked, for a direction once it is retired (`HeldForRetiredDirection`): default on. */
  getRetiredDirectionWakes(): boolean {
    return this.get("retired-direction-wakes") !== false;
  }

  setRetiredDirectionWakes(enabled: boolean): void {
    this.set("retired-direction-wakes", enabled);
  }

  /** Whether a saved setup token is tried before the sign-in-once-more card (`SavedSetupTokenTries`): default on. */
  getSavedTokenFirst(): boolean {
    return this.get("saved-token-first") !== false;
  }

  setSavedTokenFirst(enabled: boolean): void {
    this.set("saved-token-first", enabled);
  }

  /**
   * The check of existing tasks under way (docs/task-tags.md, "Checking
   * existing tasks"), kept so a restart resumes it; null once it ends or
   * stops. `at` is when it started, which fixes the tasks it reads.
   */
  getTagCheck(): SavedTagCheck | null {
    const parsed = savedTagCheckSchema.safeParse(this.get("tag-check"));
    return parsed.success ? parsed.data : null;
  }

  setTagCheck(check: SavedTagCheck | null): void {
    if (check) this.set("tag-check", savedTagCheckSchema.parse(check));
    else this.remove("tag-check");
  }

  /**
   * Where automatic tagging's reads of new tasks start: set when it begins
   * asking, so turning it on, or a first start of a build that has it,
   * leaves the tasks filed before to a check; then moved up to the newest
   * task each time nothing is owed. Absent until it first begins.
   */
  getTagAutoSince(): number | null {
    const parsed = z.number().finite().safeParse(this.get("tag-auto-since"));
    return parsed.success ? parsed.data : null;
  }

  setTagAutoSince(at: number): void {
    this.set("tag-auto-since", at);
  }

  /**
   * The start of the local day whose morning digest last ran (docs/card-threads.md,
   * "The morning digest"): a morning runs once. Absent until the first one.
   */
  getNoteDigestDay(): number | null {
    const parsed = z.number().finite().safeParse(this.get("note-digest-day"));
    return parsed.success ? parsed.data : null;
  }

  setNoteDigestDay(dayStart: number): void {
    this.set("note-digest-day", dayStart);
  }

  /** Whether the captain's words run the acts their click runs: default on. */
  getWordsActLikeClicks(): boolean {
    return this.get("words-act-like-clicks") !== false;
  }

  setWordsActLikeClicks(enabled: boolean): void {
    this.set("words-act-like-clicks", enabled);
  }

  /** The daily lock's switch (docs/daily-lock.md): default on, its row written only while off. */
  getDailyLockOn(): boolean {
    return this.get("daily-lock") !== false;
  }

  setDailyLockOn(on: boolean): void {
    if (on) this.remove("daily-lock");
    else this.set("daily-lock", false);
  }

  /** The last day the captain confirmed, `YYYY-MM-DD` (`src/core/dailyLock/`). */
  getDailyLockConfirmed(): string | null {
    const value = this.get("daily-lock-confirmed");
    return typeof value === "string" ? value : null;
  }

  setDailyLockConfirmed(day: string): void {
    this.set("daily-lock-confirmed", day);
  }

  /** Whether tool calls and commands show on the live feed (docs/tool-activity.md): default on. */
  getToolActivity(): boolean {
    return this.get("tool-activity") !== false;
  }

  setToolActivity(enabled: boolean): void {
    this.set("tool-activity", enabled);
  }

  /** Notifications when the window is not front (P2): default on. */
  getNotificationsEnabled(): boolean {
    return this.get("notifications") !== false;
  }

  setNotificationsEnabled(enabled: boolean): void {
    this.set("notifications", enabled);
  }

  /**
   * The folder the person chose for new projects (Settings -> Projects);
   * null = the app's own fleet root. `RepoRegistry` validates every write.
   */
  getProjectsFolder(): string | null {
    const parsed = projectsFolderSchema.safeParse(this.get("projects-folder"));
    return parsed.success ? parsed.data.path : null;
  }

  setProjectsFolder(path: string | null): void {
    this.set("projects-folder", path === null ? null : { path });
  }

  /**
   * The connection file this computer reads custom connections from
   * (Settings → Intelligence); null = none. `CustomApiFileSource` checks each write.
   */
  getCustomApiFile(): string | null {
    const parsed = projectsFolderSchema.safeParse(this.get("custom-api-file"));
    return parsed.success ? parsed.data.path : null;
  }

  setCustomApiFile(path: string | null): void {
    this.set("custom-api-file", path === null ? null : { path });
  }

  /** Presence default (D-17): dock on. Start-at-login lives with the OS. */
  getShowInDock(): boolean {
    const parsed = dockSchema.safeParse(this.get("dock"));
    return parsed.success ? parsed.data.showInDock : true;
  }

  setShowInDock(showInDock: boolean): void {
    this.set("dock", { showInDock });
  }

  getFlag(key: string): boolean {
    return this.get(`flag:${key}`) === true;
  }

  setFlag(key: string, value: boolean): void {
    this.set(`flag:${key}`, value);
  }

  /**
   * The fixed model the Firstmate agent runs on (captain decision Q2).
   * Null means not chosen yet; the agent derives a subscription-based
   * default once and persists it here so behavior never silently changes.
   */
  getFirstmateModel(): PiModelRefView | null {
    return this.projected("firstmate-model", () => {
      const parsed = piModelRefViewSchema.safeParse(this.get("firstmate-model"));
      return parsed.success ? parsed.data : null;
    });
  }

  setFirstmateModel(model: PiModelRefView | null): void {
    this.set("firstmate-model", model);
  }

  /** Persist the model and its provider-compatible account as one attachment choice. */
  setFirstmateBinding(model: PiModelRefView | null, accountId: string | null): void {
    this.db.transaction(() => {
      this.setFirstmateModel(model);
      this.setFirstmateAccount(accountId);
    })();
  }

  /**
   * The flagship account the Firstmate agent is bound to (broker phase 6):
   * a broker-derived default chosen once and persisted, exactly parallel to
   * the fixed Firstmate model - user-visible, never silently changed except
   * by the sibling-rebind ladder, which announces itself.
   */
  getFirstmateAccount(): string | null {
    const value = this.get("firstmate-account");
    return typeof value === "string" && value.length > 0 ? value : null;
  }

  setFirstmateAccount(accountId: string | null): void {
    this.set("firstmate-account", accountId);
  }

  /** The Firstmate agent's rolling session file (captain decision Q4). */
  getFirstmateSessionFile(): string | null {
    const value = this.get("firstmate-session-file");
    return typeof value === "string" && value.length > 0 ? value : null;
  }

  setFirstmateSessionFile(path: string | null): void {
    this.set("firstmate-session-file", path);
  }

  /**
   * The Firstmate's rolling session on the Claude seat, by the client's
   * session id: the Claude backend's resume pointer beside the Pi file's.
   */
  getFirstmateClaudeSession(): string | null {
    const value = this.get(FIRSTMATE_CLAUDE_SESSION);
    return typeof value === "string" && value.length > 0 ? value : null;
  }

  setFirstmateClaudeSession(sessionId: string | null): void {
    this.set(FIRSTMATE_CLAUDE_SESSION, sessionId);
  }

  /**
   * The Firstmate's rolling session on the Antigravity seat, by the
   * program's conversation id, kept in the seat's own folder.
   */
  getFirstmateAntigravitySession(): string | null {
    const value = this.get("firstmate-antigravity-session");
    return typeof value === "string" && value.length > 0 ? value : null;
  }

  setFirstmateAntigravitySession(sessionId: string | null): void {
    this.set("firstmate-antigravity-session", sessionId);
  }

  /**
   * Where the Firstmate's seat was when the captain moved it off a paused
   * account (W1 S9): the provider and account it left and why, and whether
   * the "move back" card has been offered since that account served again.
   * Null once the seat is back, or the captain chose another model.
   */
  getFirstmateMovedFrom(): FirstmateMovedFrom | null {
    const parsed = firstmateMovedFromSchema.safeParse(this.get("firstmate-moved-from"));
    return parsed.success ? parsed.data : null;
  }

  setFirstmateMovedFrom(movedFrom: FirstmateMovedFrom | null): void {
    this.set("firstmate-moved-from", movedFrom);
  }

  /**
   * The pause the Firstmate's seat is in (W1 S9): the account, its class,
   * and where its card offered to move. Durable, so a restart neither
   * repeats the pause's feed line and ledger row nor leaves its card up
   * once the account serves again. Null while the seat serves.
   */
  getFirstmatePaused(): FirstmatePaused | null {
    const parsed = firstmatePausedSchema.safeParse(this.get("firstmate-paused"));
    return parsed.success ? parsed.data : null;
  }

  setFirstmatePaused(paused: FirstmatePaused | null): void {
    this.set("firstmate-paused", paused);
  }

  /**
   * The nearly spent preferred accounts crew work is passing over
   * (`PreferredSwitches`, its one writer), each with the model whose pick
   * started it. Keyed by provider and computer.
   */
  getPreferredSwitches(): PreferredSwitches {
    const parsed = preferredSwitchesSchema.safeParse(this.get("preferred-switches"));
    return parsed.success ? parsed.data : {};
  }

  setPreferredSwitches(switches: PreferredSwitches): void {
    this.set("preferred-switches", switches);
  }

  /**
   * The bounded record of the Firstmate's recent turns a seat move carries
   * across (`seatDigest.ts`), oldest first. An unreadable record is empty.
   */
  getFirstmateSeatDigest(): SeatDigestEntry[] {
    const parsed = z.array(seatDigestEntrySchema).safeParse(this.get("firstmate-seat-digest"));
    return parsed.success ? parsed.data : [];
  }

  setFirstmateSeatDigest(entries: readonly SeatDigestEntry[]): void {
    this.set("firstmate-seat-digest", entries);
  }

  /** The first mate's measured reload; an unreadable record is none. */
  getFirstmateReload(): FirstmateReload | null {
    const parsed = firstmateReloadSchema.safeParse(this.get("firstmate-reload"));
    return parsed.success ? parsed.data : null;
  }

  setFirstmateReload(reload: FirstmateReload | null): void {
    this.set("firstmate-reload", reload);
  }

  /** The first mate's commands still running outside their turn (`commandWaits.ts`), oldest first. */
  getFirstmateLeftCommands(): LeftCommand[] {
    const parsed = z.array(leftCommandSchema).safeParse(this.get("firstmate-left-commands"));
    return parsed.success ? parsed.data : [];
  }

  setFirstmateLeftCommands(commands: readonly LeftCommand[]): void {
    this.set("firstmate-left-commands", commands);
  }

  /** What the person interrupted, until the next turn is served its line (`firstmateInterrupt.ts`). */
  getFirstmateInterrupted(): InterruptedRun | null {
    const parsed = interruptedRunSchema.safeParse(this.get("firstmate-interrupted"));
    return parsed.success ? parsed.data : null;
  }

  setFirstmateInterrupted(run: InterruptedRun | null): void {
    this.set("firstmate-interrupted", run);
  }

  /** The supervision session's rolling session file (design B). */
  getSupervisionSessionFile(): string | null {
    const value = this.get("supervision-session-file");
    return typeof value === "string" && value.length > 0 ? value : null;
  }

  setSupervisionSessionFile(path: string | null): void {
    this.set("supervision-session-file", path);
  }

  /**
   * Declined app-raised offers kept at the home (INF-9313 part 2): offer kind,
   * subject, choices offered and when the no came. An unreadable record is empty.
   */
  getOfferDeclines(): OfferDecline[] {
    const parsed = offerDeclinesSchema.safeParse(this.get("app-offer-declines"));
    return parsed.success ? parsed.data : [];
  }

  setOfferDeclines(entries: readonly OfferDecline[]): void {
    this.set("app-offer-declines", entries);
  }
}
