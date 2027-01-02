import { describe, expect, it } from "vitest";
import { chooseRequest, type PartReach, requestPasses } from "../scripts/affected-phone";
import { loadYamlFile, workflowString } from "./helpers/releaseWorkflows";

// A phone request that names its parts waited about 6 minutes on the fork's Linux runner for a comparison whose result
// it never reads, since each compared version writes every generated phone file again
// (docs/testing/fork_named-phone-requests.md).
const workflow = loadYamlFile(".github/workflows/phone.yml") as {
  jobs: { request: { steps: { id?: string; env?: Record<string, string> }[] } };
};
const chooser = workflow.jobs.request.steps.find(({ id }) => id === "request-select");

describe("a phone request that names its parts", () => {
  it("is compared with itself, and one that names none with its base", () => {
    const base = (inputs: Record<string, unknown>) =>
      workflowString(chooser?.env?.BASE_REF ?? "", { inputs });
    for (const affected of [true, false]) {
      expect(base({ affected, parts: "", base: "origin/main" })).toBe("origin/main");
      expect(base({ affected, parts: "", base: "inf/stacked-below" })).toBe("inf/stacked-below");
      expect(base({ affected, parts: "", base: "" })).toBe("origin/main");
      expect(base({ affected, parts: "cards-form rest", base: "origin/main" })).toBe("HEAD");
      expect(base({ affected, parts: "cards-form", base: "inf/stacked-below" })).toBe("HEAD");
    }
  });

  it("is dealt the same passes whatever the change reaches", () => {
    const reached: PartReach[] = [
      {
        part: "cards-form",
        distance: 0,
        why: "its test code changed",
        repeat: true,
        repeatTests: ["testCardsForm"],
        toolTests: ["PhoneWaitsTests"],
      },
      { part: "rest", distance: 1, why: "reached" },
    ];
    for (const reach of [reached, []])
      expect(
        requestPasses(
          chooseRequest(["cards-form", "rest"], reach, { explicit: true, named: true }),
        ),
      ).toEqual([
        { device: "ipad", part: "rest", round: 1 },
        { device: "iphone", part: "cards-form", round: 1 },
        { device: "iphone", part: "rest", round: 1 },
      ]);
  });
});
