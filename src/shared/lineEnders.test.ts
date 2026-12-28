import { expect, test } from "vitest";
import { LINE_ENDER_CASES } from "./fork_lineEnderCases";
import { DEFAULT_LINE_ENDERS, lineEnderWords, matchLineEnder } from "./lineEnders";

/**
 * Intent (the captain's ask): a message ending in one of their line enders,
 * such as bravely, gravely or beverly, sends what stands before it. The
 * phrases are ones their other dictation apps test.
 */

const rest = (text: string) => matchLineEnder(text, DEFAULT_LINE_ENDERS.words)?.rest ?? null;

test("a last word that is a line ender leaves what stands before it, and any other leaves none", () => {
  for (const { text, rest: expected } of LINE_ENDER_CASES) expect(rest(text), text).toBe(expected);
});

test("a list with no words matches nothing", () => {
  expect(matchLineEnder("status bravely", [])).toBeNull();
});

test("the words typed into the list are kept one each, folded and once", () => {
  expect(lineEnderWords("Bravely, lap; over-lap  LAP, don’t.")).toEqual([
    "bravely",
    "lap",
    "don't",
  ]);
});
