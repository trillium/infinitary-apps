import type { PLACED_SPEC_FIELDS } from "../placed/sessionCrossing";

/**
 * What crosses to a crew host beside what crosses to every computer that runs
 * work (`PLACED_SPEC_FIELDS`, src/core/placed/sessionCrossing.ts): a host is on
 * the home's own computer, so what another computer makes for itself the app
 * makes here and names as the conversation opens. Everything else stays or
 * crosses as it does there. The build fails for a field that comes to cross to
 * every computer, which then needs no row here.
 */
type Fields = typeof PLACED_SPEC_FIELDS;
type StaysElsewhere = {
  [K in keyof Fields]: Fields[K] extends { readonly stays: string } ? K : never;
}[keyof Fields];

export const HOSTED_SPEC_FIELDS = ["cwd", "scratch"] as const satisfies readonly StaysElsewhere[];

/** The folders the app made for a task's conversation to run in, sent with its open. */
export type NamedFolders = Record<(typeof HOSTED_SPEC_FIELDS)[number], string>;
