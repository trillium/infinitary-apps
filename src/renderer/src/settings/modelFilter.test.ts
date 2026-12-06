import { describe, expect, it } from "vitest";
import {
  boardProviders,
  filterIsOn,
  type ModelFilter,
  matchesFilter,
  NO_FILTER,
} from "./modelFilter";

/**
 * The captain's ask for the Models board, "this feature set needs the
 * ability to filter it down", and its approved plan (INA-114): every typed
 * word must appear in the provider, label or id; none picked means every
 * provider; New keeps only the newly arrived. The rows are the Not in use
 * lane from the captain's own picture, in its order: Antigravity 1,
 * Copilot 5, OpenCode Go 26, six of them marked new.
 */

type Row = { provider: string; providerLabel: string; id: string; label: string; isNew?: true };

const ANTIGRAVITY = "google-antigravity";
const COPILOT = "github-copilot";
const GO = "opencode-go";

const row = (provider: string, label: string, id: string, isNew?: true): Row => ({
  provider,
  providerLabel: { [ANTIGRAVITY]: "Antigravity", [COPILOT]: "Copilot", [GO]: "OpenCode Go" }[
    provider
  ] as string,
  id,
  label,
  ...(isNew ? { isNew } : {}),
});

const NOT_IN_USE: Row[] = [
  row(ANTIGRAVITY, "Gemini 4 Hydrogen", "gemini-4-hydrogen"),
  row(COPILOT, "GPT-5.3 Codex", "gpt-5.3-codex"),
  row(COPILOT, "Claude Sonnet 4.6", "claude-sonnet-4.6"),
  row(COPILOT, "Claude Haiku 4.5 (latest)", "claude-haiku-4.5"),
  row(COPILOT, "MAI Code 2", "mai-code-2", true),
  row(COPILOT, "MAI Code 2 Flash", "mai-code-2-flash", true),
  row(GO, "Qwen3.8 Flash", "qwen3.8-flash"),
  row(GO, "Qwen3.8 Max", "qwen3.8-max"),
  row(GO, "Qwen3.7 Plus", "qwen3.7-plus"),
  row(GO, "Kimi K2.7 Code", "kimi-k2.7-code"),
  row(GO, "MiMo-V2.6-Flash", "mimo-v2.6-flash"),
  row(GO, "MiMo-V2.6-Pro", "mimo-v2.6-pro"),
  row(GO, "MiMo V2.5", "mimo-v2.5"),
  row(GO, "GLM-5.3", "glm-5.3"),
  row(GO, "GLM-5.3-Flash", "glm-5.3-flash"),
  row(GO, "Step 5 Preview", "step-5-preview"),
  row(GO, "Gemini 4 Argon", "gemini-4-argon"),
  row(GO, "LongCat 2.5 Free", "longcat-2.5-free", true),
  row(GO, "LongCat-2.0", "longcat-2.0"),
  row(GO, "Muse Spark 1.3 Contributor", "muse-spark-1.3-contributor"),
  row(GO, "DeepSeek V4.1 Flash", "deepseek-v4.1-flash"),
  row(GO, "Kimi K3.1 Pro", "kimi-k3.1-pro"),
  row(GO, "MiniMax M3.1 Flash", "minimax-m3.1-flash"),
  row(GO, "MiniMax-M3", "minimax-m3"),
  row(GO, "Beam Free", "beam-free"),
  row(GO, "DeepSeek V4 Pro (New)", "deepseek-v4-pro"),
  row(GO, "Hy3", "hy3"),
  row(GO, "Hy4", "hy4", true),
  row(GO, "Hy4 flash Free", "hy4-flash-free", true),
  row(GO, "Hy4 preview", "hy4-preview"),
  row(GO, "Iceman Contributor Free", "iceman-contributor-free"),
  row(GO, "Qwen4 Max", "qwen4-max", true),
];

const shown = (filter: Partial<ModelFilter>): string[] =>
  NOT_IN_USE.filter((model) => matchesFilter(model, { ...NO_FILTER, ...filter })).map(
    (model) => `${model.providerLabel} ${model.label}`,
  );

describe("the Models board's filter", () => {
  it("shows every model while nothing is typed or picked, and counts as off", () => {
    expect(shown({})).toHaveLength(32);
    expect(filterIsOn(NO_FILTER)).toBe(false);
    // Spaces alone are no words.
    expect(shown({ query: "   " })).toHaveLength(32);
    expect(filterIsOn({ ...NO_FILTER, query: "   " })).toBe(false);
  });

  it("keeps a model when every typed word appears in its provider, label or id, in any order", () => {
    expect(shown({ query: "flash" })).toEqual([
      "Copilot MAI Code 2 Flash",
      "OpenCode Go Qwen3.8 Flash",
      "OpenCode Go MiMo-V2.6-Flash",
      "OpenCode Go GLM-5.3-Flash",
      "OpenCode Go DeepSeek V4.1 Flash",
      "OpenCode Go MiniMax M3.1 Flash",
      "OpenCode Go Hy4 flash Free",
    ]);
    expect(shown({ query: "FREE hy4" })).toEqual(["OpenCode Go Hy4 flash Free"]);
    // The provider is a word to match: "copilot claude" is Copilot's Claudes.
    expect(shown({ query: "claude copilot" })).toEqual([
      "Copilot Claude Sonnet 4.6",
      "Copilot Claude Haiku 4.5 (latest)",
    ]);
    // The id alone holds the hyphen the label spells with a space.
    expect(shown({ query: "k2.7-code" })).toEqual(["OpenCode Go Kimi K2.7 Code"]);
    expect(shown({ query: "flash opus" })).toEqual([]);
    expect(filterIsOn({ ...NO_FILTER, query: "flash" })).toBe(true);
  });

  it("keeps only the picked providers, every provider when none is picked", () => {
    expect(shown({ providers: [ANTIGRAVITY, COPILOT] })).toEqual([
      "Antigravity Gemini 4 Hydrogen",
      "Copilot GPT-5.3 Codex",
      "Copilot Claude Sonnet 4.6",
      "Copilot Claude Haiku 4.5 (latest)",
      "Copilot MAI Code 2",
      "Copilot MAI Code 2 Flash",
    ]);
    expect(shown({ providers: [GO] })).toHaveLength(26);
    expect(shown({ query: "gemini 4", providers: [GO] })).toEqual(["OpenCode Go Gemini 4 Argon"]);
    expect(filterIsOn({ ...NO_FILTER, providers: [GO] })).toBe(true);
  });

  it("keeps only models with the new mark when New is picked, not a label that says new", () => {
    expect(shown({ newOnly: true })).toEqual([
      "Copilot MAI Code 2",
      "Copilot MAI Code 2 Flash",
      "OpenCode Go LongCat 2.5 Free",
      "OpenCode Go Hy4",
      "OpenCode Go Hy4 flash Free",
      "OpenCode Go Qwen4 Max",
    ]);
    expect(shown({ newOnly: true, providers: [GO], query: "free" })).toEqual([
      "OpenCode Go LongCat 2.5 Free",
      "OpenCode Go Hy4 flash Free",
    ]);
    expect(filterIsOn({ ...NO_FILTER, newOnly: true })).toBe(true);
  });

  it("offers each provider on the board once, in the board's order", () => {
    expect(boardProviders(NOT_IN_USE)).toEqual([
      { provider: ANTIGRAVITY, label: "Antigravity" },
      { provider: COPILOT, label: "Copilot" },
      { provider: GO, label: "OpenCode Go" },
    ]);
  });
});
