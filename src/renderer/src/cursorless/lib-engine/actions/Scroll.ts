// @ts-nocheck: vendored; upstream does not enable noUncheckedIndexedAccess.
import type { IDE } from "../../lib-common/index";
import {
  FlashStyle,
  groupBy,
  RevealLineAt,
  toLineRange,
} from "../../lib-common/index";
import type { Target } from "../typings/target.types";
import type { SimpleAction, ActionReturnValue } from "./actions.types";

class Scroll implements SimpleAction {
  constructor(
    private ide: IDE,
    private at: RevealLineAt,
  ) {
    this.run = this.run.bind(this);
  }

  async run(targets: Target[]): Promise<ActionReturnValue> {
    const selectionGroups = groupBy(targets, (t: Target) => t.editor);

    const lines = Array.from(selectionGroups, ([editor, targets]) => {
      return {
        lineNumber: getLineNumber(targets, this.at),
        range: getContentRange(targets),
        editor,
      };
    });

    const originalEditor = this.ide.activeEditableTextEditor;

    for (const lineWithEditor of lines) {
      const editor = this.ide.getEditableTextEditor(lineWithEditor.editor);
      // Infinitary: a window editor scrolls to the targets' own characters,
      // since one of its lines can be a whole paragraph (README).
      if ("revealRangeAt" in editor) {
        await editor.revealRangeAt(lineWithEditor.range, this.at);
      } else {
        await editor.revealLine(lineWithEditor.lineNumber, this.at);
      }
    }

    // If necessary focus back original editor
    if (originalEditor != null && !originalEditor.isActive) {
      await originalEditor.focus();
    }

    const decorationTargets = targets.filter((target) => {
      const visibleRanges = target.editor.visibleRanges;
      const startLine = visibleRanges[0].start.line;
      const endLine = visibleRanges[visibleRanges.length - 1].end.line;
      // Don't show decorations for selections that are larger than the visible range
      return (
        target.contentRange.start.line > startLine ||
        target.contentRange.end.line < endLine ||
        (target.contentRange.start.line === startLine &&
          target.contentRange.end.line === endLine)
      );
    });

    await this.ide.flashRanges(
      decorationTargets.map((target) => ({
        editor: target.editor,
        range: toLineRange(target.contentRange),
        style: FlashStyle.referenced,
      })),
    );

    return {
      thatTargets: targets,
    };
  }
}

export class ScrollToTop extends Scroll {
  constructor(ide: IDE) {
    super(ide, RevealLineAt.top);
  }
}

export class ScrollToCenter extends Scroll {
  constructor(ide: IDE) {
    super(ide, RevealLineAt.center);
  }
}

export class ScrollToBottom extends Scroll {
  constructor(ide: IDE) {
    super(ide, RevealLineAt.bottom);
  }
}

function getContentRange(targets: Target[]) {
  return targets
    .map((target) => target.contentRange)
    .reduce((range, next) => range.union(next));
}

function getLineNumber(targets: Target[], at: RevealLineAt) {
  let startLine = Number.MAX_SAFE_INTEGER;
  let endLine = 0;
  for (const target of targets) {
    startLine = Math.min(startLine, target.contentRange.start.line);
    endLine = Math.max(endLine, target.contentRange.end.line);
  }

  if (at === RevealLineAt.top) {
    return startLine;
  }
  if (at === RevealLineAt.bottom) {
    return endLine;
  }
  return Math.floor((startLine + endLine) / 2);
}
