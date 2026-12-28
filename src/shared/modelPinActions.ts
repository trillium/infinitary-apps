import { z } from "zod";
import type { ActionLine } from "./actions";
import { type RoutingSettings, restoredPins } from "./quota";

/** The catalog line for the ordered model pins (docs/intelligence-buckets.md). */
export const modelPinLines = {
  "model-pins": {
    fields: ["pins", "dormantPins"],
    area: "intelligence",
    tier: "asked",
    change: "inf:settings:routing:set",
    current: "inf:settings:routing:get",
    value: z
      .strictObject({
        pins: z
          .array(z.strictObject({ provider: z.string().min(1), id: z.string().min(1) }))
          .optional(),
        restore: z.literal(true).optional(),
      })
      .refine((v) => (v.pins === undefined) !== (v.restore === undefined), {
        // i18n-exempt: served to the first mate, a model, never shown
        message: "model-pins takes pins, or restore alone",
      }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Replace the ordered model pins that Infinitary tries first. restore true puts back the saved pins (dormant) after the current ones, as Settings → Intelligence's Restore does.",
    toRequest: (v, c) => {
      const routing = c as RoutingSettings;
      if (v.restore !== true) return [{ ...routing, pins: v.pins }];
      if (!routing.dormantPins?.length) throw new Error("No saved pins to restore.");
      return [restoredPins(routing)];
    },
    readValue: (c) => ({
      pins: (c as RoutingSettings).pins,
      dormant: (c as RoutingSettings).dormantPins ?? [],
    }),
    done: (v) =>
      // i18n-exempt: activity trail line matching sibling actions
      `model pins ${(v.pins as { provider: string; id: string }[]).map((p) => `${p.provider}/${p.id}`).join(", ") || "cleared"}`,
  },
} as const satisfies Record<string, ActionLine>;
