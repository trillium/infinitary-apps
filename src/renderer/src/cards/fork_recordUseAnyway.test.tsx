import type { RecordBar } from "@shared/recordBarRule";
import { ElementType, parseDocument } from "htmlparser2";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { recordUseAnyway } from "./fork_recordUseAnyway";
import { RecordPaneFooter } from "./RecordPaneChrome";

/**
 * FORK-1915 (docs/use-when.md, "Use anyway"): a task's could-not-start line
 * names the Use when rule holding an account with room and offers one click,
 * from the captain's ask for a way to prove to the first mate that an
 * account it is not taking still has inference left.
 */

type Node = {
  type: string;
  name?: string;
  data?: string;
  attribs?: Record<string, string>;
  children?: Node[];
};

// Monday 2026-12-28, local time: Work's session reset at 1:20 PM.
const SESSION_RESET = new Date(2026, 11, 28, 13, 20).getTime();
const PASS = { account: "acct-Work", until: SESSION_RESET };
const NOTICE =
  "Could not start. Work has 69% left, but its Use when rule holds it: at most 10 agents at once, with 191 counted now. No other account that serves this model can take it now.";

function footer(next: RecordBar["next"], withPass: boolean, blocked = false): Node {
  const html = renderToStaticMarkup(
    <RecordPaneFooter
      bar={{ end: "drop-task", next, blocked }}
      effects={{ parts: [], waiting: [], underway: [] }}
      taskId="task-1915"
      taskKey="FORK-1915"
      revision={0}
      notice={NOTICE}
      onRun={() => Promise.resolve()}
      onShowCard={() => {}}
      {...recordUseAnyway(withPass ? PASS : undefined, "task-1915")}
    />,
  );
  return parseDocument(html) as unknown as Node;
}

/** Each slot's button words, by the slot's name, in the order drawn. */
function slots(root: Node): [string, string][] {
  const found: [string, string][] = [];
  // A button's pending words are hidden from the reader until it works.
  const text = (node: Node): string =>
    node.attribs && "aria-hidden" in node.attribs
      ? ""
      : node.type === ElementType.Text
        ? (node.data ?? "")
        : (node.children ?? []).map(text).join("");
  const visit = (node: Node) => {
    const slot = node.attribs?.["data-record-slot"];
    if (node.type === ElementType.Tag && slot) {
      const button = (node.children ?? []).find((child) => child.name === "button");
      found.push([slot, button ? text(button).trim() : ""]);
      return;
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(root);
  return found;
}

describe("the record's Use anyway", () => {
  it("sits beside Try again with the time its rule is set aside until", () => {
    expect(slots(footer("try-again", true))).toEqual([
      ["end", "Drop task"],
      ["use-anyway", "Use anyway until 1:20pm"],
      ["next", "Try again"],
    ]);
  });

  it("is not drawn when the notice carries no offer, as with the switch off", () => {
    expect(slots(footer("try-again", false))).toEqual([
      ["end", "Drop task"],
      ["next", "Try again"],
    ]);
  });

  // A press while Try again cannot run would set the pass and then meet the start's refusal.
  it("is disabled with Try again while the task is blocked", () => {
    const disabled = (root: Node, slot: string): boolean | undefined => {
      let found: boolean | undefined;
      const visit = (node: Node) => {
        if (node.attribs?.["data-record-slot"] === slot) {
          const button = (node.children ?? []).find((child) => child.name === "button");
          found = button?.attribs ? "disabled" in button.attribs : undefined;
          return;
        }
        for (const child of node.children ?? []) visit(child);
      };
      visit(root);
      return found;
    };
    expect(disabled(footer("try-again", true, true), "use-anyway")).toBe(true);
    expect(disabled(footer("try-again", true, true), "next")).toBe(true);
    expect(disabled(footer("try-again", true, false), "use-anyway")).toBe(false);
  });
});
