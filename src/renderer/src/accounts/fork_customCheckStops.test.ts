import {
  type CustomApiFailureCategory,
  customApiFailureCategorySchema,
  customOllamaIssueSchema,
} from "@shared/customApi";
import { customCheckStops } from "@shared/fork_customCheckStops";
import { expect, it } from "vitest";
import { placeCustomApiFailure } from "./customApiFailures";

/**
 * FORK-383's review: the rule for which failure ends a connection's other
 * checks had two copies, and the command's let a server that fails every
 * request be asked again for each model, where Save stops. One rule serves
 * both now, and the form marks a model's own line for exactly the failures
 * that rule leaves running, or the line under Save would point at the wrong
 * place (docs/custom-api.md, "Setup, models and selection").
 */
type Found = NonNullable<Parameters<typeof customCheckStops>[1]["after"]>;

const FOUND: Found[] = [
  {},
  ...customOllamaIssueSchema.options.map((ollama) => ({ ollama })),
  { settingsRefused: true, reasoningProfile: "openai/gpt-5" },
  { settingsRefused: true },
  { cacheRefused: true },
];

it("marks the model's own line for exactly the failures that leave the other checks running", () => {
  const disagreed: string[] = [];
  const category = (one: CustomApiFailureCategory) => {
    for (const listed of [true, false])
      for (const after of FOUND) {
        const { at } = placeCustomApiFailure(one, {
          address: "https://gateway.internal.example/v1",
          stage: "check",
          model: "glimmer-1",
          listed,
          ...(after.ollama ? { ollama: after.ollama } : {}),
          ...(after.settingsRefused && after.reasoningProfile
            ? { settingsRefused: true, profile: after.reasoningProfile }
            : {}),
          ...(after.cacheRefused ? { cacheRefused: true } : {}),
        });
        if (customCheckStops(one, { listed, after }) === (at === "row"))
          disagreed.push(`${one} ${JSON.stringify({ listed, ...after })}: ${at}`);
      }
  };
  for (const one of customApiFailureCategorySchema.options) category(one);

  expect(disagreed).toEqual([]);
});

it("stops for the address, the key and the server, and not for one model", () => {
  const stops = (one: CustomApiFailureCategory) => customCheckStops(one, { listed: true });

  expect(
    (["network", "key-rejected", "rate-limit", "server"] as const).map((one) => stops(one)),
  ).toEqual([true, true, true, true]);
  expect(
    (["incompatible", "timeout", "not-found", "limits"] as const).map((one) => stops(one)),
  ).toEqual([false, false, false, false]);
});
