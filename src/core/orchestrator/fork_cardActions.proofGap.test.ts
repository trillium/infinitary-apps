/**
 * The captain's answer on the weekly decision-pattern plan (card
 * decision-patterns-week-dec-26, question `proofgap`: "Yes, for gap answers
 * only: ... live checks, real data and client work still ask"): under Just
 * handle it, in the captain's own project, a Careful-free task's proof-gap
 * card whose recommended answer only accepts a gap is answered by the app,
 * recorded as a decided entry, with no card. Each case drives a crewmate's
 * report and card through the crew harness and reads the task's record and
 * the stage.
 */

import type { ValidationScenario } from "@shared/liveValidation";
import type { Rigor } from "@shared/rigor";
import { describe, expect, it, vi } from "vitest";
import {
  endTurn,
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { seedProject } from "../workspace/seedProject";

fakeCrewTimersEachTest();

const HEAD = "a".repeat(40);
const TITLE = "Proceed without the device check?";
const ACCEPT = { id: "accept-gap", label: "Proceed without it", default: true };
const HOLD = { id: "keep-held", label: "Keep the change held" };

const scenario = (id: string, extra: Partial<ValidationScenario> = {}): ValidationScenario => ({
  id,
  source: "The change opens the device's settings.",
  importance: "required",
  action: `Run ${id} on the device.`,
  expected: "The settings open.",
  adverse: "They stay closed.",
  environment: "A paired phone",
  signal: "The phone's screen",
  boundary: "A real phone",
  ...extra,
});

type Given = {
  /** The project's origin: none keeps it on this computer, the captain's own. */
  origin?: string | null;
  rigor?: Rigor;
  /** The task's own care, asked apart from its project's. */
  taskRigor?: Rigor;
  setting?: "ask" | "recommend" | "choose" | "handle";
  /** The recorded requests of the task: gap ids, or a check. */
  requests?: ("gap-a" | "gap-b" | "check-a")[];
  /** The card's bound request, and any further gaps on its checklist. */
  bind?: { request: string; action: string; gaps?: string[] };
  actions?: { id: string; label: string; default?: boolean; effect?: unknown }[];
  /** The reason a crewmate names on a card that is the captain's choice. */
  reason?: "outside" | "captain-only";
};

async function raised(given: Given = {}) {
  const crewmate = fakeCrewmate();
  const h = setup(crewmate);
  seedProject(h.db, {
    id: "app",
    name: "app",
    path: scratchDir("infinitary-app-"),
    origin: given.origin ?? null,
    delivery: "direct-pr",
    ...(given.rigor ? { rigor: given.rigor } : {}),
  });
  const { taskId } = await h.supervisor.intake.commission({
    title: "Open the device settings",
    intent: intentOf("open the device settings"),
    repoId: "app",
  });
  await vi.waitFor(() => expect(crewmate.promptCalls).toHaveLength(1));
  h.tasks.updateFields(
    taskId,
    {
      policies: {
        decisionCards: given.setting ?? "handle",
        ...(given.taskRigor ? { rigor: given.taskRigor } : {}),
      },
    },
    "firstmate",
  );
  vi.mocked(h.workspace.branchHead).mockResolvedValue(HEAD);
  const report = h.specs[0]?.onReport;
  if (!report) throw new Error("the crewmate's report is not bound");
  const requests = given.requests ?? ["gap-a"];
  const scenarios = [
    scenario("gap-a"),
    scenario("gap-b"),
    scenario("check-a", { resources: "Your paired phone", cost: "No cost" }),
  ].filter((item) => requests.includes(item.id as never));
  await report("The checks.", undefined, {
    validation: { kind: "plan", previousRevision: 0, reason: "Prove it.", scenarios },
  });
  await report("None could run.", undefined, {
    validation: {
      kind: "run",
      id: "first-run",
      head: HEAD,
      scenarioRevision: 1,
      completion: "complete",
      verdict: "inconclusive",
      reason: "No phone is reachable.",
      observations: scenarios.map((item) => ({
        scenario: item.id,
        result: "untested" as const,
        live: false,
        actual: "Not run.",
        evidence: [],
        standIns: ["The automated settings test"],
        unproven: [item.expected],
        attempted: ["The automated settings test"],
        missingCapability: "A paired phone",
        reason: "No phone is reachable.",
      })),
      evidence: [],
    },
  });
  const ask = (id: string, scenarioId = id) =>
    report(`${id} needs your answer.`, undefined, {
      validation: {
        kind: "request",
        request:
          id === "check-a"
            ? { kind: "check", id, head: HEAD, scenario: id }
            : {
                kind: "gap",
                id,
                head: HEAD,
                scenario: scenarioId,
                missingCapability: "A paired phone",
                reason: "No phone is reachable.",
                alternatives: [{ attempted: "The automated test", result: "It passed." }],
                remedies: ["Accept the gap, or keep the change held."],
              },
      },
    });
  const raiseCard = (request = requests[0] as string) =>
    h.specs[0]?.onCard?.({
      title: TITLE,
      body: "<p>The settings test passed; no phone is reachable.</p>",
      actions: given.actions ?? [ACCEPT, HOLD],
      ...(given.reason ? { reason: given.reason } : {}),
      validationDecision: given.bind ?? { request, action: ACCEPT.id },
    });
  for (const id of requests) await ask(id);
  await raiseCard();
  await endTurn(crewmate, taskId, "The question is up.");
  await tick();
  const permissions = () => h.tasks.get(taskId)?.delivery?.liveValidation?.permissions ?? [];
  const decided = () =>
    h.tasks
      .timeline(taskId)
      .filter((event) => (event.data as { decided?: unknown } | undefined)?.decided !== undefined);
  const waiting = () => h.supervisor.cards.snapshot().some((card) => card.title === TITLE);
  return { ...h, crewmate, taskId, permissions, decided, waiting, ask, raiseCard };
}

describe("a proof-gap card under Just handle it", () => {
  it("is answered with the crew's recommendation, recorded as a decided entry, and raises no card", async () => {
    const h = await raised();
    expect(h.waiting()).toBe(false);
    expect(h.permissions().map((item) => [item.request.id, item.state])).toEqual([
      ["gap-a", "approved"],
    ]);
    expect(h.decided()).toHaveLength(1);
    // The record names the app, never the captain, as the gap's answerer.
    const answers = h.tasks
      .timeline(h.taskId)
      .filter(
        (event) => (event.data as { validationDecision?: unknown } | undefined)?.validationDecision,
      );
    expect(
      answers.map((event) => [event.text, (event.data as { answeredBy?: string }).answeredBy]),
    ).toEqual([["The app answered a live-validation request under Just handle it", "host"]]);
    expect(h.decided()[0]?.data).toMatchObject({
      decided: { choice: ACCEPT.label, question: expect.stringContaining(TITLE) },
    });
    const past = h.supervisor.cards.snapshot().filter((card) => card.title.includes(TITLE));
    expect(past).toEqual([]);
    // The crewmate hears it as the app's choice, never the captain's.
    expect(h.crewmate.promptCalls.join("\n")).toContain(
      `the app took your recommended answer "${ACCEPT.label}" (${ACCEPT.id})`,
    );
  });

  it("stops standing when the task is raised to Careful, and the captain is asked again", async () => {
    const h = await raised();
    expect(h.permissions().map((item) => [item.request.id, item.state])).toEqual([
      ["gap-a", "approved"],
    ]);
    expect(h.permissions()[0]?.answer?.by).toBe("host");
    h.tasks.updateFields(h.taskId, { policies: { rigor: "reviewed" } }, "firstmate");
    expect(h.permissions().map((item) => [item.request.id, item.state])).toEqual([
      ["gap-a", "expired"],
    ]);
    await h.ask("gap-a-again", "gap-a");
    await h.raiseCard("gap-a-again");
    await tick();
    expect(h.waiting()).toBe(true);
    expect(h.permissions().map((item) => [item.request.id, item.state])).toEqual([
      ["gap-a", "expired"],
      ["gap-a-again", "requested"],
    ]);
    expect(h.decided()).toHaveLength(1);
  });

  it("keeps a gap the captain accepted when the task is raised to Careful", async () => {
    const h = await raised({ setting: "ask" });
    const card = h.supervisor.cards.snapshot().find((item) => item.title === TITLE);
    if (!card) throw new Error("the gap card did not wait");
    h.supervisor.cardActions.act(card.id, ACCEPT.id, "chrome");
    await tick();
    expect(h.permissions()[0]?.state).toBe("approved");
    expect(h.permissions()[0]?.answer?.by).toBeUndefined();
    h.tasks.updateFields(h.taskId, { policies: { rigor: "reviewed" } }, "firstmate");
    expect(h.permissions().map((item) => [item.request.id, item.state])).toEqual([
      ["gap-a", "approved"],
    ]);
  });

  it("stops standing, on the next sweep, when the project's care turns Careful", async () => {
    const h = await raised();
    expect(h.permissions()[0]?.state).toBe("approved");
    h.repos.configure("app", { rigor: "reviewed" });
    await h.supervisor.watch.sweepGates(Date.now());
    expect(h.permissions().map((item) => [item.request.id, item.state])).toEqual([
      ["gap-a", "expired"],
    ]);
  });

  it("stops standing, on the next sweep, when the project's settings file applies Careful by itself", async () => {
    const h = await raised();
    expect(h.permissions()[0]?.state).toBe("approved");
    h.repos.applyFileSettings("app", "c".repeat(40), { rigor: "reviewed" });
    await h.supervisor.watch.sweepGates(Date.now());
    expect(h.permissions().map((item) => [item.request.id, item.state])).toEqual([
      ["gap-a", "expired"],
    ]);
  });

  it("stops standing when a task's own care is reset to its Careful project's", async () => {
    const h = await raised({ rigor: "reviewed", taskRigor: "quick" });
    expect(h.permissions().map((item) => [item.request.id, item.state])).toEqual([
      ["gap-a", "approved"],
    ]);
    h.tasks.updateFields(h.taskId, { policies: { rigor: null } }, "firstmate");
    expect(h.permissions().map((item) => [item.request.id, item.state])).toEqual([
      ["gap-a", "expired"],
    ]);
  });

  it.each([
    ["a Careful task", { rigor: "reviewed" }],
    ["a project someone else owns", { origin: "https://github.com/acme/app.git" }],
    ["a project set to Decide automatically, not Just handle it", { setting: "choose" }],
    ["a project set to Recommend defaults", { setting: "recommend" }],
    [
      "a card whose default is the hold, not the gap's acceptance",
      {
        actions: [
          { ...ACCEPT, default: false },
          { ...HOLD, default: true },
        ],
      },
    ],
    [
      "a card with an effect on a button",
      { actions: [ACCEPT, { ...HOLD, effect: { kind: "open", target: "settings" } }] },
    ],
    ["client work its crewmate names as outside", { reason: "outside" }],
    ["real data its crewmate names as captain-only", { reason: "captain-only" }],
    [
      "a check approval, which runs a live check",
      { requests: ["check-a"], bind: { request: "check-a", action: ACCEPT.id } },
    ],
    [
      "a checklist of several gaps",
      {
        requests: ["gap-a", "gap-b"],
        bind: { request: "gap-a", action: ACCEPT.id, gaps: ["gap-b"] },
      },
    ],
  ] as [string, Given][])("leaves %s for the captain", async (_name, given) => {
    const h = await raised(given);
    expect(h.waiting()).toBe(true);
    const asked = given.requests ?? ["gap-a"];
    expect(h.permissions().map((item) => [item.request.id, item.state])).toEqual(
      asked.map((id) => [id, "requested"]),
    );
    expect(h.decided()).toEqual([]);
  });
});
