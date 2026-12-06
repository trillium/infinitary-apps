import type { ClaudeTokenPoolView } from "@shared/claudeTokenPool";
import * as m from "@shared/i18n/messages.generated";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ClaudeTokenPoolRows } from "./ClaudeTokenPoolRows";
import { poolNextReason, poolSummary } from "./claudeTokenPoolWords";

// The approved preview (SCR-120): three tokens, the first one next, "token pool · 3 tokens · next on Work".
const view: ClaudeTokenPoolView = {
  rule: "order",
  reservePercent: 10,
  source: "none",
  allowPlainHttp: false,
  tokens: [
    { account: "Work", kept: "protected", fingerprint: "3fa9c21b", paused: false },
    { account: "Home", kept: "file", file: "/Users/me/tokens/home.token", paused: true },
    { account: "Side", kept: "protected", fingerprint: "a07d44e0", paused: false },
  ],
  overridden: false,
  next: { account: "Work", why: "first" },
  left: {},
};

const rows = (v: ClaudeTokenPoolView) =>
  renderToStaticMarkup(
    <ClaudeTokenPoolRows view={v} send={async () => null} announce={() => {}} changes={0} />,
  );

describe("the Claude token pool rows (SCR-120 pool-settings-ui)", () => {
  it("lists the tokens in the order a turn tries them, each by name", () => {
    const html = rows(view);
    expect(html.indexOf("Work")).toBeGreaterThan(-1);
    expect(html.indexOf("Work")).toBeLessThan(html.indexOf("Home"));
    expect(html.indexOf("Home")).toBeLessThan(html.indexOf("Side"));
  });

  it("names a pasted token by its fingerprint and a token file by its path, never a value", () => {
    const html = rows(view);
    expect(html).toContain(m.settingsClaudePoolTokenPrint({ fingerprint: "3fa9c21b" }));
    expect(html).toContain(m.settingsClaudePoolTokenFile({ file: "/Users/me/tokens/home.token" }));
    expect(html).not.toContain("sk-ant-");
  });

  it("marks the next token and the paused one on their own rows", () => {
    const html = rows(view);
    const rowOf = (name: string) =>
      html.split("<li ").find((part) => part.includes(`data-pool-row="${name}"`)) ?? "";
    expect(rowOf("Work")).toContain(m.settingsClaudePoolTokenNext());
    expect(rowOf("Home")).not.toContain(m.settingsClaudePoolTokenNext());
    expect(rowOf("Side")).not.toContain(m.settingsClaudePoolTokenNext());
    expect(rowOf("Home")).toContain('aria-checked="true"');
    expect(rowOf("Work")).toContain('aria-checked="false"');
    expect(rowOf("Side")).toContain('aria-checked="false"');
  });

  it("offers every row both arrows, and a menu with Rename, Replace token and Remove", () => {
    const html = rows(view);
    for (const name of ["Work", "Home", "Side"]) {
      expect(html).toContain(m.settingsClaudePoolTokenMoveUp({ name }));
      expect(html).toContain(m.settingsClaudePoolTokenMoveDown({ name }));
      expect(html).toContain(m.settingsClaudePoolTokenMenu({ name }));
    }
  });

  it("shows the share left when the allowance source read one", () => {
    const html = rows({ ...view, left: { Work: 72 } });
    expect(html).toContain(m.settingsClaudePoolTokenLeft({ percent: "72" }));
  });
});

describe("the box's words", () => {
  it("summarises three tokens with the one the next turn runs on", () => {
    expect(poolSummary(view)).toBe(m.settingsClaudePoolSummaryNext({ count: 3, name: "Work" }));
  });

  it("says no tokens yet for an empty pool", () => {
    expect(poolSummary({ ...view, tokens: [], next: undefined })).toBe(
      m.settingsClaudePoolSummaryNone(),
    );
  });

  it("says a run's settings file wins when the view is overridden", () => {
    expect(poolNextReason({ ...view, overridden: true })).toBe(m.settingsClaudePoolOverridden());
  });

  it("names the token that gave way and why", () => {
    const passed = {
      ...view,
      next: {
        account: "Side",
        why: "passed" as const,
        passed: { account: "Work", because: "reserve" as const },
      },
    };
    expect(poolNextReason(passed)).toBe(m.settingsClaudePoolNextPassedReserve({ name: "Work" }));
  });

  it("claims room left only when an allowance source read one", () => {
    expect(poolNextReason(view)).toBe(m.settingsClaudePoolNextFirst());
    const read = { ...view, next: { account: "Work", why: "first" as const, roomRead: true } };
    expect(poolNextReason(read)).toBe(m.settingsClaudePoolNextFirstRoom());
  });

  it("says a top token at its reserve or used up hands nothing over, instead of claiming room", () => {
    const low = (why: "reserve" | "spent") => ({
      ...view,
      next: { account: "Work", why: "first" as const, low: why },
    });
    expect(poolNextReason(low("reserve"))).toBe(m.settingsClaudePoolNextFirstReserve());
    expect(poolNextReason(low("spent"))).toBe(m.settingsClaudePoolNextFirstSpent());
  });

  it("names the paused token that sits above the next one", () => {
    const skipped = {
      ...view,
      next: { account: "Side", why: "first" as const, pausedAbove: "Home" },
    };
    expect(poolNextReason(skipped)).toBe(m.settingsClaudePoolNextFirstPaused({ name: "Home" }));
  });

  it("names the paused token above a top token that is at its reserve or used up, not 'first in your order'", () => {
    const skipped = (low: "reserve" | "spent") => ({
      ...view,
      next: { account: "Side", why: "first" as const, pausedAbove: "Home", low },
    });
    expect(poolNextReason(skipped("reserve"))).toBe(
      m.settingsClaudePoolNextPausedReserve({ name: "Home" }),
    );
    expect(poolNextReason(skipped("spent"))).toBe(
      m.settingsClaudePoolNextPausedSpent({ name: "Home" }),
    );
  });

  it("tells every token paused from every open token unreadable", () => {
    const { next: _next, ...none } = view;
    expect(poolNextReason({ ...none, blocked: "paused" })).toBe(
      m.settingsClaudePoolNextAllPaused(),
    );
    expect(poolNextReason({ ...none, blocked: "unreadable" })).toBe(
      m.settingsClaudePoolNextAllUnreadable(),
    );
  });
});
