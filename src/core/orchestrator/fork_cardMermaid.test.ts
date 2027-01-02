import { afterEach, expect, it } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { drawMermaidWhen } from "../prompts/fork_mermaidGuide";
import { openInMemoryDatabase } from "../storage/db";
import { setCardMermaid } from "../storage/fork_cardMermaid";
import { SettingsStore } from "../storage/settingsStore";
import { forkCrewSettings } from "./fork_crewSettings";

// The captain's ask of January 2027 that cards draw Mermaid graphs, behind a setting on by
// default. The home draws as a crewmate's card arrives, whichever computer the crewmate is on.

fakeCrewTimersEachTest();
afterEach(() => drawMermaidWhen(() => true));

it("draws the graph in a crewmate's card as it arrives, and sends it back once the setting is off", async () => {
  const settings = new SettingsStore(openInMemoryDatabase());
  forkCrewSettings(settings);
  const h = setup(fakeCrewmate());
  const { taskId } = await h.supervisor.intake.commission({
    title: "Draw the voice path",
    intent: intentOf("draw the voice path"),
  });
  await tick();
  const card = (id: string) => ({
    id,
    title: "How your voice reaches the agent",
    body: '<figure aria-label="Voice path"><pre class="mermaid">flowchart TD\n  mic --> agent</pre></figure>',
    actions: [],
  });
  await h.specs[0]?.onCard?.(card("drawn"));
  const drawn = h.supervisor.cards.snapshot().find((shown) => shown.taskId === taskId);
  expect(drawn?.body).toMatch(/<figure aria-label="Voice path"><svg /);

  setCardMermaid(settings, false);
  await expect(h.specs[0]?.onCard?.(card("off"))).rejects.toThrow("turned off in Settings");
});
