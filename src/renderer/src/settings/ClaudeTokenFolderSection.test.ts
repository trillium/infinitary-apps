import {
  claudeTokenFolderViewSchema,
  MINT_PROBLEMS,
  TOKEN_PASS_REASONS,
} from "@shared/claudeTokenFolder";
import * as m from "@shared/i18n/messages.generated";
import { describe, expect, it } from "vitest";
import { MINT_PROBLEM_WORDS, PASS_WORDS, routeWarnings } from "./ClaudeTokenFolderSection";

const view = claudeTokenFolderViewSchema.parse({
  folder: "/home/p/.config/claude-tokens",
  folderSource: "default",
  exists: true,
  tokens: [
    { account: "mel", digest: "0123456789abcdef", health: "usable", inUse: false, pinned: false },
  ],
  passedOver: [],
  route: "sign-in",
  pinnedUnusable: false,
  terminalTokenSet: false,
  canAdd: true,
});

describe("what the Claude token section says", () => {
  it("is quiet when no run setting comes first", () => {
    expect(routeWarnings(view)).toEqual([]);
  });

  it("says a run's token program or pool comes first", () => {
    expect(routeWarnings({ ...view, route: "run-settings" })).toEqual([
      m.settingsClaudeTokensRouteRunSettings(),
    ]);
  });

  it("says a terminal token is ignored", () => {
    expect(routeWarnings({ ...view, terminalTokenSet: true })).toEqual([
      m.settingsClaudeTokensTerminal(),
    ]);
  });

  it("words every reason a file is passed over, naming the file, and every guided-add problem", () => {
    for (const reason of TOKEN_PASS_REASONS) {
      expect(PASS_WORDS[reason]("a.token")).toContain("a.token");
    }
    for (const problem of MINT_PROBLEMS) {
      expect(MINT_PROBLEM_WORDS[problem]().length).toBeGreaterThan(0);
    }
  });

  it("carries no token value in the view's shape", () => {
    // FORK-65 added the row's name and the login it shows, never a value.
    expect(Object.keys(claudeTokenFolderViewSchema.shape.tokens.element.shape).sort()).toEqual([
      "account",
      "digest",
      "health",
      "inUse",
      "login",
      "name",
      "paused",
      "pinned",
      "unused",
      "viaTurn",
      "warning",
    ]);
  });

  it("carries each file's row name and login through the view", () => {
    const parsed = claudeTokenFolderViewSchema.parse({
      ...view,
      tokens: [
        {
          account: "mel",
          name: "Mel's laptop",
          login: "Claude account 3b1f2c4d",
          paused: true,
          health: "usable",
          inUse: false,
          pinned: false,
        },
      ],
    });
    expect(parsed.tokens[0]).toMatchObject({
      name: "Mel's laptop",
      login: "Claude account 3b1f2c4d",
      paused: true,
    });
  });
});
