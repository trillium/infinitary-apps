import { z } from "zod";

/**
 * The Short reload after a condense switch of Settings → General
 * (docs/orchestrator-contract.md, "The short reload"). On in every home; its
 * saved row, `settings.shortReload`, exists only while it is off, so a home
 * that never turned it off holds no row and needs no migration.
 */
export const shortReloadSettingsSchema = z.strictObject({ enabled: z.boolean() });
export type ShortReloadSettings = z.infer<typeof shortReloadSettingsSchema>;
