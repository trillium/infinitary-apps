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
 * Intent: the approved OpenCode plan. The session allows OpenCode's own
 * search and does not also send queries through the person's other accounts.
 */
it("keeps OpenCode's own search and does not route another account's search", () => {
  expect(servedWebSearch({ exa: true }, () => true, "opencode-free-models", "opencode")).toEqual({
    words: null,
    providerSearch: true,
    routed: false,
  });
});
