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
  setting?: "ask" | "recommend" | "choose" | "handle";
  /** The recorded requests of the task: gap ids, or a check. */
  requests?: ("gap-a" | "gap-b" | "check-a")[];
  /** The card's bound request, and any further gaps on its checklist. */
  bind?: { request: string; gaps?: string[] };
  actions?: { id: string; label: string; default?: boolean }[];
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
    { policies: { decisionCards: given.setting ?? "handle" } },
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
  const untested = scenarios.filter((item) => item.id !== "check-a");
  await report("None could run.", undefined, {
    validation: {
      kind: "run",
      id: "first-run",
      head: HEAD,
      scenarioRevision: 1,
      completion: "complete",
      verdict: "inconclusive",
      reason: "No phone is reachable.",
      observations: untested.map((item) => ({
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
  for (const id of requests)
    await report(`${id} needs your answer.`, undefined, {
      validation: {
        kind: "request",
        request:
          id === "check-a"
            ? { kind: "check", id, head: HEAD, scenario: id }
            : {
                kind: "gap",
                id,
                head: HEAD,
                scenario: id,
                missingCapability: "A paired phone",
                reason: "No phone is reachable.",
                alternatives: [{ attempted: "The automated test", result: "It passed." }],
                remedies: ["Accept the gap, or keep the change held."],
              },
      },
    });
  await h.specs[0]?.onCard?.({
    title: TITLE,
    body: "<p>The settings test passed; no phone is reachable.</p>",
    actions: given.actions ?? [ACCEPT, HOLD],
    validationDecision: given.bind ?? { request: requests[0] as string, action: ACCEPT.id },
  });
  await endTurn(crewmate, taskId, "The question is up.");
  await tick();
  const permissions = () => h.tasks.get(taskId)?.delivery?.liveValidation?.permissions ?? [];
  const decided = () =>
    h.tasks
      .timeline(taskId)
      .filter((event) => (event.data as { decided?: unknown } | undefined)?.decided !== undefined);
  const waiting = () => h.supervisor.cards.snapshot().some((card) => card.title === TITLE);
  return { ...h, crewmate, taskId, permissions, decided, waiting };
}

describe("a proof-gap card under Just handle it", () => {
  it("is answered with the crew's recommendation, recorded as a decided entry, and raises no card", async () => {
    const h = await raised();
    expect(h.waiting()).toBe(false);
    expect(h.permissions().map((item) => [item.request.id, item.state])).toEqual([
      ["gap-a", "approved"],
    ]);
    expect(h.decided()).toHaveLength(1);
    expect(h.decided()[0]?.data).toMatchObject({
      decided: { choice: ACCEPT.label, question: expect.stringContaining(TITLE) },
    });
    const past = h.supervisor.cards.snapshot().filter((card) => card.title.includes(TITLE));
    expect(past).toEqual([]);
    expect(h.crewmate.steer.mock.calls.map((call) => JSON.stringify(call[0])).join("\n")).toContain(
      ACCEPT.id,
    );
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
    ["a card with no default action", { actions: [{ ...ACCEPT, default: false }, HOLD] }],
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
    expect(h.permissions().every((item) => item.state === "requested")).toBe(true);
    expect(h.decided()).toEqual([]);
  });
});
