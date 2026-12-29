import { z } from "zod";
import type { ActionLine } from "./actions";

/**
 * The catalog line for one model's Simple work only fact (docs/routing.md):
 * the same request the Models board and a custom model's line send.
 */
export const crewSimpleOnlyLines = {
  "crew-simple-only": {
    area: "intelligence",
    tier: "asked",
    change: "inf:models:simple-only:set",
    current: "inf:models:slots",
    value: z.strictObject({
      key: z.string().regex(/^[^/]+\/.+$/),
      on: z.boolean(),
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Keep one provider/model offering to Simple work only, or let it go; while on, it sits only at Simple and the crew skips it when a request falls to Simple.",
    toRequest: (v) => [v.key, v.on],
    readValue: (c) => ({ slots: c }),
    // i18n-exempt: an operation's saved title, written in English like every catalog line's done
    done: (v) => `${v.key}: Simple work only ${v.on ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;
