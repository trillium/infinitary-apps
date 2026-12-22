import {
  type Direction,
  Position,
  Range,
  type ScopeType,
  type TextEditor,
} from "../cursorless/lib-common/index";
import { BaseScopeHandler } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/BaseScopeHandler";
import { ParagraphScopeHandler } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/ParagraphScopeHandler";
import { UrlScopeHandler } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/RegexScopeHandler";
import type { ScopeHandlerFactory } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/ScopeHandlerFactory";
import type { HostScopeHandlers } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/ScopeHandlerFactoryImpl";
import type { TargetScope } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/scope.types";
import type {
  ComplexScopeType,
  ScopeHandler,
  ScopeIteratorRequirements,
} from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/scopeHandler.types";
import { ParagraphTarget, TokenTarget } from "../cursorless/lib-engine/processTargets/targets";
import type { Target } from "../cursorless/lib-engine/typings/target.types";
import { controlAround } from "./doorPress";
import { WindowEditor } from "./windowEditor";

/**
 * A Cursorless scope that the window's page gives from its elements instead of
 * its text: each run of the page's lines whose words sit in one element is one
 * scope, from its first word to its last. Lines that sit in no such element,
 * and every text box, keep Cursorless's own handler, as in VS Code.
 */
abstract class PageElementScopeHandler extends BaseScopeHandler {
  readonly scopeType: ScopeType | undefined;
  readonly iterationScopeType: ScopeType | ComplexScopeType;
  protected readonly isHierarchical = false;

  constructor(private readonly own: ScopeHandler) {
    super();
    this.scopeType = own.scopeType;
    this.iterationScopeType = own.iterationScopeType;
  }

  /**
   * The element whose run holds a line whose words sit in `element`; null
   * leaves the line to Cursorless's own handler. `known` keeps what one
   * command found, since the page does not change while it runs.
   */
  protected abstract holderOf(element: Element, known: Map<Element, Element>): Element | null;

  protected abstract targetOf(editor: TextEditor, contentRange: Range, isReversed: boolean): Target;

  protected *generateScopeCandidates(
    editor: TextEditor,
    position: Position,
    direction: Direction,
    hints: ScopeIteratorRequirements,
  ): Iterable<TargetScope> {
    if (!(editor instanceof WindowEditor)) {
      yield* this.own.generateScopes(editor, position, direction, hints);
      return;
    }
    const scopes = this.pageScopes(editor);
    if (direction === "forward") {
      for (const scope of scopes) if (scope.domain.end.isAfterOrEqual(position)) yield scope;
    } else {
      for (const scope of scopes.reverse())
        if (scope.domain.start.isBeforeOrEqual(position)) yield scope;
    }
  }

  /** Every scope of the page in reading order, the runs and Cursorless's own between them. */
  private pageScopes(editor: WindowEditor): TargetScope[] {
    const { document } = editor;
    const known = new Map<Element, Element>();
    // A line holds one piece per element its words sit in, so a link inside a paragraph is a run of its own.
    const pieces: { line: number; at: number; end: number; holder: Element | null }[] = [];
    for (let line = 0; line < document.lineCount; line++)
      for (const piece of editor.linePieces(line)) {
        const holder = this.holderOf(piece.element, known);
        pieces.push({ line, at: piece.at, end: piece.at + piece.length, holder });
      }
    // Cursorless's own scope stays wherever no control or block holds its words, as a written-out address beside a link does.
    const heldBy = (domain: Range) =>
      pieces.some(
        (piece) =>
          piece.holder &&
          new Range(piece.line, piece.at, piece.line, piece.end).intersection(domain) !== undefined,
      );
    const scopes: TargetScope[] = [];
    for (let first = 0; first < pieces.length; first++) {
      const holder = pieces[first]?.holder;
      if (!holder) continue;
      let last = first;
      while (pieces[last + 1]?.holder === holder) last += 1;
      const head = pieces[first] as (typeof pieces)[number];
      const tail = pieces[last] as (typeof pieces)[number];
      const headText = document.lineAt(head.line).text.slice(head.at, head.end);
      const tailText = document.lineAt(tail.line).text.slice(tail.at, tail.end);
      const range = new Range(
        new Position(head.line, head.at + headText.length - headText.trimStart().length),
        new Position(tail.line, tail.at + tailText.trimEnd().length),
      );
      scopes.push({
        editor,
        domain: range,
        getTargets: (isReversed) => [this.targetOf(editor, range, isReversed)],
      });
      first = last;
    }
    for (const scope of this.own.generateScopes(editor, document.range.start, "forward"))
      if (!heldBy(scope.domain)) scopes.push(scope);
    return scopes.sort((a, b) => a.domain.start.compareTo(b.domain.start));
  }
}

/**
 * Cursorless's "link" (scope type `url`) on the page: the link or button a word
 * sits in, the control `follow` presses. A page's link shows a name, not its
 * address, and an address such as staging:8300 has no dot for Cursorless's
 * address pattern to find, so the pattern alone would refuse both.
 */
class PageLinkScopeHandler extends PageElementScopeHandler {
  protected holderOf(element: Element): Element | null {
    return controlAround(element);
  }

  protected targetOf(editor: TextEditor, contentRange: Range, isReversed: boolean): Target {
    return new TokenTarget({ editor, contentRange, isReversed });
  }
}

/**
 * Cursorless's "block" (scope type `paragraph`) on the page: the paragraph,
 * bullet or other block a word sits in, across its bold words and links.
 * Cursorless ends a paragraph at a blank line, and the page's text has none.
 */
class PageParagraphScopeHandler extends PageElementScopeHandler {
  protected holderOf(element: Element, known: Map<Element, Element>): Element {
    const passed: Element[] = [];
    let at: Element | null = element;
    let block: Element | undefined;
    while (at && !block) {
      block = known.get(at);
      if (block) break;
      passed.push(at);
      if (!laidOutInline(at)) block = at;
      at = at.parentElement;
    }
    const found = block ?? document.documentElement;
    for (const each of passed) known.set(each, found);
    return found;
  }

  protected targetOf(editor: TextEditor, contentRange: Range, isReversed: boolean): Target {
    return new ParagraphTarget({ editor, contentRange, isReversed });
  }
}

/** Whether the page lays `element` out within a line of text, as a bold word or a link is, rather than as a block of its own. */
function laidOutInline(element: Element): boolean {
  const { display } = getComputedStyle(element);
  return display.startsWith("inline") || display === "contents" || display.startsWith("ruby");
}

/** The window's own scope handlers, which the engine asks before its own (`engineHost.ts`). */
export const windowScopeHandlers: HostScopeHandlers = (
  scopeType,
  languageId,
  factory: ScopeHandlerFactory,
) => {
  switch (scopeType.type) {
    case "url":
      return new PageLinkScopeHandler(new UrlScopeHandler(factory, scopeType, languageId));
    case "paragraph":
      return new PageParagraphScopeHandler(new ParagraphScopeHandler(scopeType, languageId));
    default:
      return undefined;
  }
};
