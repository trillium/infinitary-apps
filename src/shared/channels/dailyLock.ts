import { z } from "zod";
import { dailyLockStateSchema } from "../dailyLock";

/** The daily lock's requests (docs/daily-lock.md). */
export const dailyLockChannels = {
  "inf:daily-lock:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: dailyLockStateSchema,
  },
  "inf:daily-lock:confirm": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: dailyLockStateSchema,
  },
  "inf:daily-lock:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: dailyLockStateSchema,
  },
} as const;
