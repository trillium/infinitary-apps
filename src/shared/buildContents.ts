import { z } from "zod";

/**
 * What a fork's build adds to the upstream version it stands on, newest
 * first: the title, kind and landing day of each change its release notes
 * name (docs/alpha.md, "Fork versions"). `.capabilities/contents.mjs` writes
 * it into the build's `self-map.json`.
 */
export const buildContentsSchema = z.array(
  z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    kind: z.string(),
    landed: z.iso.date(),
  }),
);
export type BuildContents = z.infer<typeof buildContentsSchema>;
