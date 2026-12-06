import { describe, expect, it } from "vitest";
import { arrange, HEAD, TASK } from "../../../tests/helpers/changePresentationsHarness";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import { stageChangePresentation } from "../pi/changePresentation";
import { recordValidation } from "../tasks/liveValidation";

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

  it("refuses a validation row's words, naming the story's live validation", async () => {
    const at = await arrange();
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
      /names a loopback address \("127\.0\.0\.1:8300"\)/,
    );
  });

  it("prepares a story that names the serving computer instead", async () => {
    const at = await arrange();
    const staged = await stageChangePresentation(
      { ...at.draft, verification: ["Opened http://studio:5173/uploads and saw the file."] },
      { taskId: TASK, worktree: at.worktree, dir: at.media },
    );
    await expect(at.service.prepare(TASK, staged, at.forge)).resolves.toBe(1);
  });
});
