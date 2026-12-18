import type { AccountView } from "@shared/accounts";
import type { AccountUseWhen } from "@shared/accountUseWhen";
import type { ApprovalMode } from "@shared/approvalMode";
import { AUTOMATIC_COMPUTER, PLACEMENT_FACTS_SINCE, type PlacementFacts } from "@shared/placement";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { RepoView } from "@shared/repos";
import type { ResourceObservation } from "@shared/resources";
import type { WorkShape } from "@shared/routingPolicy";
import type { ComputerSignIns } from "@shared/signIns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computerSelectors } from "../../../tests/helpers/accountSelectors";
import { requestDeadlinesOnLoadClock, unitLoadClock } from "../../../tests/helpers/budgets";
import { freshDatabase } from "../../../tests/helpers/database";
import type { QuotaService } from "../quota/quotaService";
import { AccountSelector } from "../routing/accountRouter";
import { accountUseWhenSource } from "../routing/accountUseWhenSource";
import { ModelSlots } from "../routing/modelSlots";
import { Router } from "../routing/router";
import { openInMemoryDatabase } from "../storage/db";
import { DecisionStore } from "../storage/decisionStore";
import { SettingsStore } from "../storage/settingsStore";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { AutomaticPlacement, type AutomaticWait } from "./automaticPlacement";
import type { ComputerResourceFeed } from "./computerResourceFeed";
import type { WorkDevices } from "./workDevices";

beforeEach(() => requestDeadlinesOnLoadClock(unitLoadClock()));

// FORK-567: a task in an Automatic project that no computer can take only
// because Use when rules hold its models says the Use when wait with until
// when, and a Use on limit says the Use on wait, as a This computer start
// does (docs/use-when.md, "When nothing is allowed"). Each computer's
// routing is the real Router over that computer's real account selector,
// so the limit is the one routing reads from the saved rule and Use on.

// A rule's hours are read in this computer's time zone.
const at = (hour: number) => new Date(2026, 11, 14, hour, 0).getTime();
const NOW = at(14);
const OPUS = { provider: CLAUDE_PROVIDER_ID, id: "claude-opus-5-5" };
const SONNET = { provider: CLAUDE_PROVIDER_ID, id: "claude-sonnet-5-5" };
const GROK = { provider: "xai", id: "grok-4.7" };
const NIGHTS: AccountUseWhen = {
  use: "rules",
  when: [{ k: "hours", from: 23, to: 7, days: "every" }],
};
const EVENINGS: AccountUseWhen = {
  use: "rules",
  when: [{ k: "hours", from: 20, to: 23, days: "every" }],
};
const PROJECT = "project-site";
// A program only the Mac mini has, so only it can take the project's tasks.
const ONLY_THERE = "pdf-render";

const observation: ResourceObservation = {
  epoch: "4f0c2a8e-6b1d-4c3e-9a57-2d8f1e0b7c64",
  sequence: 1,
  status: "sampled",
  sampleMs: 250,
  cpu: { logicalCpus: 10, idleFraction: 0.8 },
  memory: {
    totalBytes: 25_165_824 * 1024,
    freeBytes: 12_000_000 * 1024,
    purgeableBytes: 0,
    fileBackedBytes: 0,
  },
};

/** A seat is a Claude account serving Opus and Sonnet, or with `grok` a Grok key serving Grok. */
type Seat = { id: string; rule?: AccountUseWhen; useOn?: string[]; grok?: true };

const providerOf = (seat: Seat) => (seat.grok ? GROK.provider : CLAUDE_PROVIDER_ID);
const modelsOf = (seat: Seat) => (seat.grok ? [GROK] : [OPUS, SONNET]);

function account(seat: Seat): AccountView {
  return {
    id: seat.id,
    providerId: providerOf(seat),
    kind: seat.grok ? "api_key" : "subscription_oauth",
    label: `${seat.id}@example.com`,
    enabled: true,
    connected: true,
    pinned: false,
    createdAt: 1,
    ...(seat.grok ? {} : { claudeLogin: "own-folder" as const }),
    ...(seat.useOn ? { useOn: seat.useOn } : {}),
  };
}

/**
 * One Automatic project's comparison: this computer with `home` seats, and,
 * when `there` is given, a Mac mini with those seats. With `onlyThere` the
 * project needs a program only the Mac mini has. `mode` is the crew's
 * approval mode on every computer, Full access when absent. With
 * `heldAfterCommit` or `modeAfterCommit` the task is first committed to a
 * computer, then that rule is saved on every home seat or that mode chosen,
 * and the committed task compared again.
 */
async function compare(
  setup: {
    home: Seat[];
    there?: Seat[];
    onlyThere?: boolean;
    mode?: ApprovalMode;
    heldAfterCommit?: AccountUseWhen;
    modeAfterCommit?: ApprovalMode;
  },
  shape: WorkShape = { kind: "fix" },
) {
  const db = openInMemoryDatabase();
  const settings = new SettingsStore(db);
  let mode = setup.mode ?? "full";
  for (const seat of setup.home) if (seat.rule) settings.setAccountUseWhen(seat.id, seat.rule);
  for (const seat of setup.there ?? [])
    if (seat.rule) settings.setAccountUseWhen(`${seat.id}@mini`, seat.rule);
  const useWhen = accountUseWhenSource(
    settings,
    () => undefined,
    () => NOW,
    { listActive: () => [] },
    () => undefined,
  );
  const decisions = new DecisionStore(db);
  const home = new AccountSelector({
    pool: {
      list: (providerId?: string) =>
        setup.home
          .filter((seat) => providerId === undefined || providerId === providerOf(seat))
          .map((seat) => ({
            id: seat.id,
            providerId: providerOf(seat),
            label: seat.id,
            enabled: true,
          })),
      pinnedAccount: () => undefined,
      connectedSync: () => true,
      withheldReason: () => undefined,
      markSelected: () => {},
      limitedToSync: (accountId) => setup.home.find((seat) => seat.id === accountId)?.useOn,
    },
    useWhen,
    quota: { latest: () => undefined },
    flagshipAccountId: () => null,
    decisions,
    projectOf: () => PROJECT,
    now: () => NOW,
  });
  const homeModels = [OPUS, SONNET, GROK].filter((model) =>
    setup.home.some((seat) => modelsOf(seat).includes(model)),
  );
  const slots = new ModelSlots({
    settings,
    accounts: () =>
      setup.home.map((seat) => ({
        accountId: seat.id,
        accountLabel: seat.id,
        providerId: providerOf(seat),
        models: modelsOf(seat),
      })),
    quotaModels: () => undefined,
  });
  const router = new Router({
    decisions,
    settings,
    quota: {
      latestModels: () => ({
        generatedAt: "now",
        models: [
          { provider: "claude", id: OPUS.id, label: "opus", effectivePercentRemaining: 80 },
          { provider: "claude", id: SONNET.id, label: "sonnet", effectivePercentRemaining: 80 },
          { provider: "grok", id: GROK.id, label: "grok", effectivePercentRemaining: 80 },
        ],
      }),
      latest: () => undefined,
    } as unknown as QuotaService,
    availableModels: () => homeModels,
    slots,
    crewMode: () => mode,
    servesProject: (provider, taskId, modelId, placed) =>
      home.servesProject(provider, taskId, modelId, placed),
    servesRules: (provider, taskId, modelId, placed) =>
      home.servesRules(provider, taskId, modelId, placed),
    ruleWaitUntil: (taskId) => home.ruleWaitUntil(taskId),
  });
  const signIns: ComputerSignIns = {
    providers: [],
    accounts: (setup.there ?? []).map(account),
    quota: { generatedAt: new Date(NOW).toISOString(), fetchedAt: NOW, providers: [] },
    served: (setup.there ?? []).map((seat) => ({ accountId: seat.id, models: modelsOf(seat) })),
  };
  const tasks = new TaskService({ db: freshDatabase(), strict: true });
  const resource = {
    status: "fresh" as const,
    observation,
    ageMs: 0,
    memoryUsedBytes: 13_000_000 * 1024,
  };
  const homeFacts: PlacementFacts = {
    system: "macos",
    chip: "arm64",
    physicalComputerId: "a".repeat(64),
    tools: { git: "available", [ONLY_THERE]: setup.onlyThere ? "unavailable" : "available" },
    projectAccess: "available",
  };
  const site: RepoView = {
    id: "repo-site",
    name: "site",
    path: "/projects/site",
    setupKind: "clone",
    kind: "project",
    origin: "https://github.com/o/site.git",
    host: { kind: "github", name: "github.com" },
    delivery: "direct-pr",
    autonomy: false,
    rigor: null,
    runsOn: AUTOMATIC_COMPUTER,
    ...(setup.onlyThere ? { placementRequirements: { tools: [ONLY_THERE] } } : {}),
  };
  const placement = new AutomaticPlacement({
    selectors: () =>
      computerSelectors(() => signIns, {
        now: () => NOW,
        // This Mac's own account facts, as every computer builds them (`ownAccountFacts`).
        home: () => ({
          accounts: setup.home.map(account),
          quota: { generatedAt: new Date(NOW).toISOString(), fetchedAt: NOW, providers: [] },
          served: setup.home.map((seat) => ({ accountId: seat.id, models: modelsOf(seat) })),
        }),
        decisions,
        projectOf: () => PROJECT,
        useWhen,
      }),
    tasks,
    resources: {
      onSample: () => () => {},
      readCurrent: async () => {},
      snapshot: () => ({
        computers: [
          { computerId: null, reading: resource },
          { computerId: "mini", reading: resource },
        ],
      }),
      sampledAt: () => undefined,
    } as unknown as ComputerResourceFeed,
    work: {
      onWorkDevice: () => () => {},
      inReach: () => true,
      version: () => ({ contract: PLACEMENT_FACTS_SINCE }),
      ask: async () => ({
        system: "macos",
        chip: "arm64",
        physicalComputerId: "d".repeat(64),
        tools: { git: "available", [ONLY_THERE]: "available" },
        projectAccess: "available",
        signIns,
      }),
    } as unknown as WorkDevices,
    devices: () =>
      setup.there
        ? [
            {
              id: "mini",
              kind: "mac",
              name: "Mac mini",
              pairedAt: NOW,
              system: "macos",
              chip: "arm64",
            },
          ]
        : [],
    router,
    repo: () => site,
    catalog: () => [
      { ...OPUS, name: "Claude Opus 5.5" },
      { ...SONNET, name: "Claude Sonnet 5.5" },
      { ...GROK, name: "Grok 4.7" },
    ],
    now: () => Date.now(),
    running: () => false,
    localFacts: async () => homeFacts,
    home: () => ({ system: "macos", chip: "arm64" }),
  });
  const task = seedTask(tasks, {
    id: "task-1",
    title: "Fix the site footer",
    repoId: site.id,
    status: "queued",
    ...(shape.override_model_id ? { shape } : {}),
  });
  try {
    const first = await placement.choose(task, site, task.title, shape);
    let answer = first;
    if (setup.heldAfterCommit || setup.modeAfterCommit) {
      if (!first || !("computerId" in first))
        throw new Error("the first comparison chose no computer");
      if (setup.heldAfterCommit)
        for (const seat of setup.home) settings.setAccountUseWhen(seat.id, setup.heldAfterCommit);
      if (setup.modeAfterCommit) mode = setup.modeAfterCommit;
      answer = await placement.choose(task, site, task.title, shape);
    }
    const notes = tasks
      .timeline(task.id)
      .flatMap((event) => (event.kind === "note" ? [event.text] : []));
    return { answer, notes };
  } finally {
    placement.dispose();
  }
}

const waitOf = (answer: unknown) => answer as AutomaticWait | undefined;

describe("An Automatic task no computer takes only because of a limit", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits on the Use when of a computer that runs work, naming when its rules next allow it", async () => {
    const { answer } = await compare({
      home: [],
      there: [
        { id: "seat-a", rule: NIGHTS },
        { id: "seat-b", rule: NIGHTS },
      ],
      onlyThere: true,
    });
    expect(answer && "computerId" in answer).toBe(false);
    expect(waitOf(answer)?.limited).toEqual({ useWhenOnly: true, useWhenUntil: at(23) });
  });

  it("waits on the Use on of a computer that runs work whose every account leaves the project out", async () => {
    const { answer } = await compare({
      home: [],
      there: [
        { id: "seat-a", useOn: ["project-other"] },
        { id: "seat-b", useOn: ["project-other"] },
      ],
      onlyThere: true,
    });
    expect(waitOf(answer)?.limited).toEqual({ useOnOnly: true });
  });

  it("starts on a computer that runs work whose account's Use on names the project", async () => {
    const { answer } = await compare({
      home: [],
      there: [{ id: "seat-a", useOn: [PROJECT] }],
      onlyThere: true,
    });
    expect(answer && "computerId" in answer ? answer.computerId : undefined).toBe("mini");
  });

  it("names the soonest moment the rules allow it on any computer held by Use when", async () => {
    const { answer } = await compare({
      home: [{ id: "claude", rule: NIGHTS }],
      there: [{ id: "seat-a", rule: EVENINGS }],
    });
    expect(waitOf(answer)?.limited).toEqual({ useWhenOnly: true, useWhenUntil: at(20) });
  });

  it("holds this computer on Use when instead of choosing it with no model", async () => {
    const { answer, notes } = await compare({ home: [{ id: "claude", rule: NIGHTS }] });
    expect(notes.filter((note) => note.startsWith("Automatic chose"))).toEqual([]);
    expect(waitOf(answer)?.limited).toEqual({ useWhenOnly: true, useWhenUntil: at(23) });
  });

  it("says the Use when wait, not the named-model wait, for a model the captain named that the rule holds", async () => {
    const { answer } = await compare(
      { home: [{ id: "claude", rule: NIGHTS }] },
      { kind: "fix", override_model_id: `${OPUS.provider}/${OPUS.id}` },
    );
    expect(waitOf(answer)?.limited).toEqual({ useWhenOnly: true, useWhenUntil: at(23) });
    expect(waitOf(answer)?.namedUnserved).toBeUndefined();
  });

  // A task committed to this computer before a rule holds the model the
  // captain named says the limit's wait on its retried start, never the
  // named-model wait (docs/helper.md, "Automatic starts").
  it("says the Use when wait for a named model on this computer once a rule holds it after commit", async () => {
    const { answer } = await compare(
      { home: [{ id: "claude" }], heldAfterCommit: NIGHTS },
      { kind: "fix", override_model_id: `${OPUS.provider}/${OPUS.id}` },
    );
    expect(waitOf(answer)?.limited).toEqual({ useWhenOnly: true, useWhenUntil: at(23) });
    expect(waitOf(answer)?.namedUnserved).toBeUndefined();
  });

  it("says the Use when wait, not a hold on the level's reset, for a premium ask the rule holds", async () => {
    const { answer } = await compare(
      { home: [{ id: "claude", rule: NIGHTS }] },
      { kind: "fix", premium_ask: true },
    );
    expect(waitOf(answer)?.limited).toEqual({ useWhenOnly: true, useWhenUntil: at(23) });
    expect(waitOf(answer)?.held).toBeUndefined();
  });
});

// FORK-588: the crew's approval mode outside Full access keeps every model
// but Claude's from a crewmate (docs/managed-policy.md, "Approval modes"),
// so a task no Claude model can take on any computer says the crew-actions
// wait, as a This computer start says it, and this computer is not chosen
// on its runtime default for it.
describe("An Automatic task no computer takes only because of the crew's approval mode", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("holds this computer on the approval mode instead of choosing it with no model", async () => {
    const { answer, notes } = await compare({ home: [{ id: "grok", grok: true }], mode: "ask" });
    expect(notes.filter((note) => note.startsWith("Automatic chose"))).toEqual([]);
    expect(waitOf(answer)?.limited).toEqual({ approvalOnly: "ask" });
  });

  it("waits on the approval mode of a computer that runs work whose every account is Grok's", async () => {
    const { answer } = await compare({
      home: [],
      there: [
        { id: "seat-a", grok: true },
        { id: "seat-b", grok: true },
      ],
      onlyThere: true,
      mode: "auto",
    });
    expect(answer && "computerId" in answer).toBe(false);
    expect(waitOf(answer)?.limited).toEqual({ approvalOnly: "auto" });
  });

  it("says the crew-actions wait, not the named-model wait, for a named model the mode keeps out", async () => {
    const { answer } = await compare(
      { home: [{ id: "grok", grok: true }], mode: "ask" },
      { kind: "fix", override_model_id: `${GROK.provider}/${GROK.id}` },
    );
    expect(waitOf(answer)?.limited).toEqual({ approvalOnly: "ask" });
    expect(waitOf(answer)?.namedUnserved).toBeUndefined();
  });

  // A task committed to this computer before the mode left Full access says
  // the crew-actions wait on its retried start, never the named-model wait.
  it("says the crew-actions wait for a named model on this computer once the mode changes after commit", async () => {
    const { answer } = await compare(
      { home: [{ id: "grok", grok: true }], modeAfterCommit: "ask" },
      { kind: "fix", override_model_id: `${GROK.provider}/${GROK.id}` },
    );
    expect(waitOf(answer)?.limited).toEqual({ approvalOnly: "ask" });
    expect(waitOf(answer)?.namedUnserved).toBeUndefined();
  });
});
