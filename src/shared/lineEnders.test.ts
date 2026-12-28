import { expect, test } from "vitest";
import { DEFAULT_LINE_ENDERS, lineEnderWords, matchLineEnder } from "./lineEnders";

/**
 * Intent (the captain's ask): a message ending in one of their line enders,
 * such as bravely, gravely or beverly, sends what stands before it. The
 * phrases are ones their other dictation apps test.
 */

const rest = (text: string) => matchLineEnder(text, DEFAULT_LINE_ENDERS.words)?.rest ?? null;

test("a last word that is a line ender leaves the sentence before it", () => {
  expect(rest("Please move the meeting to Thursday, bravely.")).toBe(
    "Please move the meeting to Thursday.",
  );
  expect(rest("Move it to Thursday bravely")).toBe("Move it to Thursday");
  expect(rest("status, bravely.")).toBe("status.");
  expect(rest("tell Dana I will be late, Beverly")).toBe("tell Dana I will be late.");
  expect(rest("Is it merged? Gravely")).toBe("Is it merged?");
  expect(rest("first line\nsecond line briefly")).toBe("first line\nsecond line");
  expect(rest("send the report LAP!")).toBe("send the report");
  expect(rest("bravely.")).toBe("");
});

test("only the whole last word counts", () => {
  expect(rest("he fought bravely for hours")).toBeNull();
  expect(rest("put it on the overlap")).toBeNull();
  expect(rest("the second over-lap")).toBeNull();
  expect(rest("open notes.lap")).toBeNull();
  expect(rest('the word is "bravely"')).toBeNull();
  expect(matchLineEnder("status bravely", [])).toBeNull();
});

test("the words typed into the list are kept one each, folded and once", () => {
  expect(lineEnderWords("Bravely, lap; over-lap  LAP, don’t.")).toEqual([
    "bravely",
    "lap",
    "don't",
  ]);
});
