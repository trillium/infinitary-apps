import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { select } from "../scripts/affected-journeys.ts";

/**
 * FORK-2384's goal: a change inside the fork's own table of reads picks the
 * journeys that cover it. Pull request 585 moved `cursorless.cheatsheet` from
 * the read catalog into `forkReads`, which the catalog spreads in, and its
 * review found that a later change there would no longer pick
 * fork_browser-door-own-answers, which reads it by name.
 *
 * The two modules are cut from that pull request; the contract and the journey
 * are this tree's own.
 */
const READS = `import { z } from "zod";
import { forkReads } from "./fork_reads";
import { panelSettingNamesSchema } from "./panelSettingNames";

function entry<C extends InvokeChannel, A extends z.ZodType>(
  definition: ReadEntry<C, A>,
): ReadEntry<C, A> {
  return definition;
}

export const readCatalog = {
  "settings.current": entry({
    channel: "inf:settings:current",
    args: z.strictObject({ names: panelSettingNamesSchema }),
    toRequest: (args) => [args.names],
    invalidate: {
      pushes: ["inf:shell:preferences", "inf:settings:hats"],
      events: (event) => event.type === "personalized",
    },
  }),
  ...forkReads,
} as const;
`;
const FORK_READS = `import { z } from "zod";
import type { InvokeChannel } from "./ipc";
import type { ReadEntry } from "./reads";

const noArgs = z.strictObject({});

function entry<C extends InvokeChannel, A extends z.ZodType>(
  definition: ReadEntry<C, A>,
): ReadEntry<C, A> {
  return definition;
}

export const forkReads = {
  "cursorless.cheatsheet": entry({
    channel: "inf:cursorless:spoken-forms",
    args: noArgs,
    toRequest: () => [],
    invalidate: {
      pollMs: 5_000,
      sameValue: (current, next) => JSON.stringify(current) === JSON.stringify(next),
    },
  }),
} as const;
`;
const CUT = new Map([
  ["src/shared/reads.ts", READS],
  ["src/shared/fork_reads.ts", FORK_READS],
]);
const journey = "tests/e2e/fork_browser-door-own-answers.spec.ts";

const before = (file: string) => {
  const path = new URL(`../${file}`, import.meta.url);
  return CUT.get(file) ?? (existsSync(path) ? readFileSync(path, "utf8") : undefined);
};
const chosenFor = (file: string, from: string, to: string) => {
  const text = before(file) ?? "";
  expect(text.split(from)).toHaveLength(2);
  const after = text.replace(from, () => to);
  return Object.fromEntries(
    select({
      changed: [file],
      sourceDiff: "",
      specs: [journey, "tests/e2e/now-panel.spec.ts"],
      read: (path) => (path === file ? after : before(path)),
      readBefore: before,
    }),
  );
};
const reads = {
  [journey]: [
    "reads cursorless.cheatsheet, whose message inf:cursorless:spoken-forms the change edits",
  ],
};

describe("a read the catalog spreads in from the fork's own table", () => {
  it("picks the journey naming the read for a change inside that table alone", () => {
    expect(chosenFor("src/shared/fork_reads.ts", "pollMs: 5_000", "pollMs: 10_000")).toEqual(reads);
  });

  it("picks it for a change to a declaration the table's entry uses", () => {
    expect(
      chosenFor("src/shared/fork_reads.ts", "noArgs = z.strictObject({})", "noArgs = z.object({})"),
    ).toEqual(reads);
  });

  it("picks it for a change to the channel the read carries", () => {
    const channel = '"inf:cursorless:spoken-forms": {\n    effect: "read",';
    expect(
      chosenFor("src/shared/channels/settings.ts", channel, channel.replace("read", "change")),
    ).toEqual(reads);
  });
});
