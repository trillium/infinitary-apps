import { expect, it, vi } from "vitest";
import { original, saved } from "../../../tests/helpers/savedStory";

// This file chains real git and is not about the utility-QoS clamp, so what
// the product spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

// The captain's ask of January 2027 that cards draw Mermaid graphs: a merge card is a card too, and
// its own part is the one place a crewmate draws on it.
it("draws the graph in a change story's own part, and keeps nothing of one it cannot draw", async () => {
  const at = await saved();
  at.readHead.mockResolvedValue(original);
  const revisions = () =>
    at.tasks.delivery.changePresentation("ab12cd34", at.tasks.get("ab12cd34")?.branch)?.revisions ??
    [];
  const before = revisions().length;
  const part = (text: string) => ({
    ...at.story,
    whatChangedPart: `<figure aria-label="The path"><pre class="mermaid">${text}</pre></figure>`,
  });
  const prepare = at.service.publication.preparePresentation.bind(at.service.publication);
  expect(await prepare("ab12cd34", part("flowchart TD\n  a[Mic --> b"))).toContain(
    'Could not prepare the change story: Card refused: Mermaid graph "The path": Error at line 2',
  );
  expect(revisions()).toHaveLength(before);
  await prepare("ab12cd34", part("flowchart TD\n  a --> b"));
  expect(revisions().at(-1)?.whatChangedPart).toMatch(/^<figure aria-label="The path"><svg /);
});
