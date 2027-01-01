import { z } from "zod";
import { cardButtonWordsSettingsSchema } from "./cardButtonWords";

/** The fork's own pushes, spread into `pushContract` (./ipc.ts) so a new one adds no line there. */
export const forkPushes = {
  // The switch for saying a card's button, whole, after every write (docs/talon-door.md).
  "inf:settings:card-button-words": { payload: cardButtonWordsSettingsSchema, surface: "core" },
  // Whether About Infinitary shows the build's full version, after every write (docs/alpha.md, "Fork versions").
  "inf:settings:about-build-version": { payload: z.boolean(), surface: "core" },
} as const;
