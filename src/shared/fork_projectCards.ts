import { z } from "zod";

/**
 * The Project cards switch of Settings → General (docs/fork_project-cards.md): a
 * row of its own, `settings.projectCards`, that opens the Projects panel and
 * its card for each project. On in every home; a person turns it off.
 */
export const projectCardsSettingsSchema = z.strictObject({ enabled: z.boolean() });
export type ProjectCardsSettings = z.infer<typeof projectCardsSettingsSchema>;

export const DEFAULT_PROJECT_CARDS: ProjectCardsSettings = { enabled: true };
