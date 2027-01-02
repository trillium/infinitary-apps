import { afterEach, expect, it } from "vitest";
import { createAppTools } from "../pi/appTools";
import { drawMermaid } from "../pi/fork_cardMermaid";
import { crewGuideText } from "./crewGuides";
import { GUIDE_READ } from "./firstmateGuides";
import { drawMermaidWhen, MERMAID_GUIDE } from "./fork_mermaidGuide";

// The captain's ask of January 2027 that the crewmate's and the first mate's card guides say how
// to write a Mermaid graph. The guides stop saying it with the switch off, when no card draws one.

async function firstmateGuide(name: string): Promise<string> {
  const tool = createAppTools({
    dispatch: () => {
      throw new Error("A guide read asks no core request.");
    },
    actor: () => ({ kind: "firstmate", wake: "captain" }),
  }).find((candidate) => candidate.name === "app_state");
  if (!tool) throw new Error("Missing app_state");
  return JSON.parse((await tool.run({ read: GUIDE_READ, args: { name } })).text).value.text;
}

afterEach(() => drawMermaidWhen(() => true));

it("tells a crewmate in its cards guide and the first mate in its figures guide, while cards draw graphs", async () => {
  expect(crewGuideText("cards")).toContain(MERMAID_GUIDE);
  expect(await firstmateGuide("figures")).toContain(MERMAID_GUIDE);
  expect(await firstmateGuide("questions")).not.toContain("mermaid");
  drawMermaidWhen(() => false);
  expect(crewGuideText("cards")).not.toContain("mermaid");
  expect(await firstmateGuide("figures")).not.toContain("mermaid");
});

it("shows an example a card draws as it stands", async () => {
  const example = MERMAID_GUIDE.match(/<figure.*<\/figure>/s)?.[0] ?? "";
  expect(await drawMermaid(example)).toMatch(/^<figure aria-label="What it shows"><svg /);
});
