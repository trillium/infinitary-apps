import type { CatalogModelView } from "@shared/quota";
import { servedWebSearch } from "@shared/webSearch";
import { expect, it } from "vitest";
import { route } from "../routing/routingEngine";

/**
 * Intent: the approved OpenCode plan. With no allowance reading, a free
 * model at Simple ranks behind a measured paid model at Simple.
 */
it("ranks an unmeasured OpenCode free model behind a measured paid model in the same slot", () => {
  const catalog: CatalogModelView[] = [
    {
      provider: "codex",
      id: "gpt-5.5",
      label: "gpt-5.5",
      effectivePercentRemaining: 40,
      paceStatus: "on_pace",
      spendPriority: 1,
    },
  ];
  const decision = route({
    catalog,
    available: [
      { provider: "openai-codex", id: "gpt-5.5" },
      { provider: "opencode-free-models", id: "deepseek-v4.1-flash-free" },
    ],
    slotted: [
      { provider: "openai-codex", id: "gpt-5.5", slot: "low" },
      { provider: "opencode-free-models", id: "deepseek-v4.1-flash-free", slot: "low" },
    ],
    pins: [],
    bucket: "low",
  });
  expect(decision.choice).toEqual({ provider: "openai-codex", id: "gpt-5.5" });
});

/**
 * Intent: the approved OpenCode plan. The session denies OpenCode's own
 * search, so a crewmate there searches through the app.
 */
it("gives an OpenCode crewmate the app's routed search, since its own is denied", () => {
  expect(
    servedWebSearch({ exa: true }, () => true, "opencode-free-models", "opencode"),
  ).toMatchObject({ providerSearch: false, routed: true });
});
