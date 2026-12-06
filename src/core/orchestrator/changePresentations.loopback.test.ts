import { createHash } from "node:crypto";
import { copyFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MAP_DATA } from "../../../tests/helpers/architectureMap";
import { arrange, HEAD, TASK } from "../../../tests/helpers/changePresentationsHarness";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import { stageChangePresentation } from "../pi/changePresentation";
import { recordValidation } from "../tasks/liveValidation";
import { ChangePresentations } from "./changePresentations";

/** A task whose record holds one plan and one run, seeded as the host would have kept them. */
function seedRecord(at: Awaited<ReturnType<typeof arrange>>): void {
  const proof = recordValidation(
    recordValidation(
      undefined,
      {
        kind: "plan",
        previousRevision: 0,
        reason: "The page opens.",
        scenarios: [
          {
            id: "open-page",
            source: "The captain's words.",
            importance: "required" as const,
            action: "Open the page.",
            expected: "It opens.",
            adverse: "It does not.",
            environment: "The app with a scripted model.",
            signal: "The page shows.",
            boundary: "The page",
          },
        ],
      },
      { head: HEAD, deviceId: null, at: 1 },
    ),
    {
      kind: "run",
      id: "open",
      head: HEAD,
      scenarioRevision: 1,
      completion: "complete",
      verdict: "inconclusive" as const,
      reason: "The page could not be reached.",
      observations: [
        {
          scenario: "open-page",
          result: "untested" as const,
          live: false,
          actual: "Nothing ran.",
          evidence: [],
          standIns: [],
          unproven: [],
          attempted: ["Tried the page."],
          reason: "The page could not be reached.",
        },
      ],
      evidence: [],
    },
    { head: HEAD, deviceId: null, at: 2 },
  );
  seedDelivery(at.tasks, TASK, { liveValidation: proof });
}

// The captain: all localhost names in cards are replaced by the Tailscale
// short name. A saved story's words and the validation record's words are
// drawn on the merge card, so a loopback name in them is refused where the
// story is prepared, naming the words that hold it, not later at the card.
describe("a story whose words name a loopback address", () => {
  it("refuses a verification line, naming it, and saves no revision", async () => {
    const at = await arrange();
    const staged = await stageChangePresentation(
      { ...at.draft, verification: ["Opened http://localhost:5173/uploads and saw the file."] },
      { taskId: TASK, worktree: at.worktree, dir: at.media },
    );
    await expect(at.service.prepare(TASK, staged, at.forge)).rejects.toThrow(
      /^the story's verification names a loopback address \("localhost:5173"\).*published where the project lives.*"the dev server on port 5173"/,
    );
    expect(at.tasks.delivery.changePresentation(TASK)?.revisions ?? []).toEqual([]);
  });

  it("refuses a validation row's words, naming the story's validation rows", async () => {
    const at = await arrange();
    seedRecord(at);
    const staged = await stageChangePresentation(
      {
        ...at.draft,
        validationRows: [
          {
            id: "open-page",
            scenario: "Open the page",
            evidence: "Read the record at 127.0.0.1:8300.",
          },
        ],
      },
      { taskId: TASK, worktree: at.worktree, dir: at.media },
    );
    await expect(at.service.prepare(TASK, staged, at.forge)).rejects.toThrow(
      /^the story's validationRows evidence names a loopback address \("127\.0\.0\.1:8300"\)/,
    );
  });

  it("refuses the record's accepted reason when it names a loopback address, naming the validation record", async () => {
    // A no-surface run's accepted reason is the reviewer's own words, which
    // the story's rows do not carry, so only the record walk reads them.
    const at = await arrange();
    let proof = recordValidation(
      undefined,
      { kind: "plan", previousRevision: 0, reason: "No surface changed.", scenarios: [] },
      { head: HEAD, deviceId: null, at: 1 },
    );
    proof = recordValidation(
      proof,
      {
        kind: "run",
        id: "none",
        head: HEAD,
        scenarioRevision: 1,
        completion: "complete",
        verdict: "no-surface" as const,
        reason: "Nothing a person sees changed.",
        observations: [],
        evidence: [],
      },
      { head: HEAD, deviceId: null, at: 2 },
    );
    proof = recordValidation(
      proof,
      {
        kind: "review",
        head: HEAD,
        revision: 1,
        code: "clear",
        coverage: "complete",
        coverageReason: "No scenario is planned.",
        effects: [],
        omitted: [],
        verdict: "no-surface" as const,
        reason: "Only the dev server at localhost:5173 serves it.",
      },
      {
        head: HEAD,
        deviceId: null,
        at: 3,
        reviewer: "review",
        assignment: { head: HEAD, revision: 1, scenarioRevision: 1, effects: [] },
      },
    );
    seedDelivery(at.tasks, TASK, { liveValidation: proof });
    const staged = await stageChangePresentation(
      { ...at.draft, validationRows: [] },
      { taskId: TASK, worktree: at.worktree, dir: at.media },
    );
    await expect(at.service.prepare(TASK, staged, at.forge)).rejects.toThrow(
      /^the validation record's reason names a loopback address \("localhost:5173"\)/,
    );
  });

  it("refuses, naming the merge card, a loopback name the story's own words do not hold but the drawn card does", async () => {
    // The map part is the app's own words on the card, drawn after the story's
    // fields are read, so only the drawn card can show a name it holds.
    const at = await arrange();
    writeFileSync(
      join(at.worktree, "map-data.json"),
      JSON.stringify({
        maps: MAP_DATA.maps,
        counts: MAP_DATA.counts,
        compare: [{ ...MAP_DATA.compare[0], label: "This change" }],
        open: { at: "src/core", changes: 0 },
      }),
    );
    copyFileSync(
      resolve("release-notes/pictures/advanced-architecture-dark.webp"),
      join(at.worktree, "map.webp"),
    );
    const staged = await stageChangePresentation(
      {
        ...at.draft,
        views: [
          {
            id: "map",
            caption: "What this change moves on the map",
            kind: "changed" as const,
            map: "map-data.json",
            before: [],
            after: [
              {
                path: "map.webp",
                alt: "The core's map with the crew box tagged changed",
                captureHead: HEAD,
                inspected: true as const,
                faults: [],
              },
            ],
          },
        ],
        noPicture: "The turn's states are internal; nothing on screen changes.",
      },
      { taskId: TASK, worktree: at.worktree, dir: at.media },
    );
    const service = new ChangePresentations({
      tasks: at.tasks,
      mediaDir: () => at.media,
      head: at.readHead,
      mapPart: async () =>
        '<section><p>Served at http://localhost:5173/map</p><script type="application/json" data-map></script></section>',
    });
    await expect(service.prepare(TASK, staged, at.forge)).rejects.toThrow(
      /^the merge card names a loopback address \("localhost:5173"\)/,
    );
  });

  it("prepares a story whose kept evidence and accepted review reason quote a loopback name the card never draws", async () => {
    // The captain's rule reads the words a person sees; a transcript kept as
    // proof is a file the card names, not words it draws.
    const at = await arrange();
    const transcript = "GET http://localhost:5173/ 200\n";
    let proof = recordValidation(
      undefined,
      {
        kind: "plan",
        previousRevision: 0,
        reason: "The page opens.",
        scenarios: [
          {
            id: "open-page",
            source: "The captain's words.",
            importance: "required" as const,
            action: "Open the page.",
            expected: "It opens.",
            adverse: "It does not.",
            environment: "The app with a scripted model.",
            signal: "The page shows.",
            boundary: "The page",
          },
        ],
      },
      { head: HEAD, deviceId: null, at: 1 },
    );
    proof = recordValidation(
      proof,
      {
        kind: "run",
        id: "open",
        head: HEAD,
        scenarioRevision: 1,
        completion: "complete",
        verdict: "go" as const,
        reason: "The page was read.",
        observations: [
          {
            scenario: "open-page",
            result: "pass" as const,
            live: true,
            actual: "The page answered.",
            evidence: ["log"],
            standIns: [],
            unproven: [],
            attempted: [],
          },
        ],
        evidence: [
          {
            id: "log",
            description: "The request log",
            digest: createHash("sha256").update(transcript).digest("hex"),
            bytes: Buffer.byteLength(transcript),
            file: "log.txt",
            text: transcript,
          },
        ],
      },
      { head: HEAD, deviceId: null, at: 2 },
    );
    proof = recordValidation(
      proof,
      {
        kind: "review",
        head: HEAD,
        revision: 1,
        code: "clear",
        coverage: "complete",
        coverageReason: "The one scenario covers the captain's words.",
        effects: [],
        omitted: [],
        verdict: "go" as const,
        reason: "The transcript shows the page served at localhost:5173.",
      },
      {
        head: HEAD,
        deviceId: null,
        at: 3,
        reviewer: "review",
        assignment: { head: HEAD, revision: 1, scenarioRevision: 1, effects: [] },
      },
    );
    seedDelivery(at.tasks, TASK, { liveValidation: proof });
    const staged = await stageChangePresentation(
      {
        ...at.draft,
        validationRows: [
          { id: "open-page", scenario: "Open the page", evidence: "The page answered." },
        ],
      },
      { taskId: TASK, worktree: at.worktree, dir: at.media },
    );
    await expect(at.service.prepare(TASK, staged, at.forge)).resolves.toBe(1);
  });

  it("prepares a story that names the server by its kind and port", async () => {
    const at = await arrange();
    const staged = await stageChangePresentation(
      { ...at.draft, verification: ["Opened the dev server on port 5173 and saw the file."] },
      { taskId: TASK, worktree: at.worktree, dir: at.media },
    );
    await expect(at.service.prepare(TASK, staged, at.forge)).resolves.toBe(1);
  });
});
