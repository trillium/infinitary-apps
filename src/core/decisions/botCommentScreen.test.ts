import type { DecisionAnswer, DecisionState } from "@shared/decisions";
import { describe, expect, it, vi } from "vitest";
import {
  BOT_COMMENT_QUESTION,
  type BotComment,
  botCommentScreen,
  botCommentState,
  botCommentText,
} from "./botCommentScreen";

// Intent: FORK-996's spec - one question per bot comment; only an answered
// "nothing" leaves a comment out; the model reads the bot's name, the kind,
// the file and line, and the words with HTML comments and images taken out,
// kept to 10,000 characters with both ends.

const SKIPPED: BotComment = {
  id: 11,
  bot: "coderabbitai[bot]",
  kind: "comment",
  body: "<!-- walkthrough_start -->\n> [!NOTE]\n> Review skipped: fewer than 10 stars.\n<!-- end -->",
};
const FINDING: BotComment = {
  id: 12,
  bot: "coderabbitai[bot]",
  kind: "line",
  path: "src/invite.ts",
  line: 42,
  body: "⚠️ Potential issue: `expires` is read before it is set.",
};

function models(answers: Record<number, DecisionAnswer>, on = true) {
  const decide = vi.fn(async (_caller: unknown, state: DecisionState) => {
    const comment = String(state.facts.comment);
    const id = comment.includes("Potential issue") ? 12 : 11;
    const answer = answers[id];
    return { screen: answer } as Record<string, DecisionAnswer>;
  });
  return { decide, allowsUse: () => on };
}
const reply = (outcome: DecisionAnswer["outcome"], value: string): DecisionAnswer => ({
  outcome,
  value,
  version: "bot1-test",
});
const answered = (value: string) => reply("answered", value);

describe("bot comment screen", () => {
  it("leaves out only the comment answered nothing", async () => {
    const m = models({ 11: answered("nothing"), 12: answered("work") });
    const quiet = await botCommentScreen(m)([SKIPPED, FINDING]);
    expect([...quiet]).toEqual([11]);
    expect(m.decide).toHaveBeenCalledTimes(2);
  });

  it("keeps a comment the model doubts, fails on or has switched off", async () => {
    for (const answer of [reply("answered", "unclear"), reply("abstained", "unclear")])
      expect((await botCommentScreen(models({ 11: answer }))([SKIPPED])).size).toBe(0);
    // A failed call carries the abstention as its value, never "nothing".
    const failed = reply("failed", "unclear");
    expect((await botCommentScreen(models({ 11: failed }))([SKIPPED])).size).toBe(0);
    const off = models({ 11: answered("nothing") }, false);
    expect((await botCommentScreen(off)([SKIPPED])).size).toBe(0);
    expect(off.decide).not.toHaveBeenCalled();
  });

  it("asks nothing about a comment with no words", async () => {
    const m = models({ 11: answered("nothing") });
    const quiet = await botCommentScreen(m)([{ ...SKIPPED, body: "  \n" }]);
    expect(quiet.size).toBe(0);
    expect(m.decide).not.toHaveBeenCalled();
  });

  it("gives the model the bot, kind, file and line, and the words without HTML comments or images", () => {
    expect(botCommentState(FINDING).facts).toEqual({
      bot: "coderabbitai[bot]",
      comment_kind: "line",
      file: "src/invite.ts:42",
      comment: "⚠️ Potential issue: `expires` is read before it is set.",
    });
    expect(botCommentText("a <!-- hidden --> b ![logo](https://x.test/a.png)\n\n\n\nc")).toBe(
      "a b \n\nc",
    );
  });

  it("keeps both ends of a long comment within 10,000 characters", () => {
    const text = botCommentText(`START${"x".repeat(20_000)}END`);
    expect(text.startsWith("START")).toBe(true);
    expect(text.endsWith("END")).toBe(true);
    expect(text).toContain("[... middle left out ...]");
    expect(text.length).toBeLessThanOrEqual(10_100);
  });

  it("asks the bot question, which abstains to unclear", () => {
    expect(BOT_COMMENT_QUESTION.abstain).toBe("unclear");
    expect(Object.keys(BOT_COMMENT_QUESTION.criteria)).toEqual(["work", "nothing", "unclear"]);
  });
});
