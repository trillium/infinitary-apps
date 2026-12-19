import {
  type Direction,
  Position,
  Range,
  type ScopeType,
  type TextEditor,
} from "../cursorless/lib-common/index";
import { BaseScopeHandler } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/BaseScopeHandler";
import { UrlScopeHandler } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/RegexScopeHandler";
import type { ScopeHandlerFactory } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/ScopeHandlerFactory";
import type { HostScopeHandlers } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/ScopeHandlerFactoryImpl";
import type { TargetScope } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/scope.types";
import type { ScopeIteratorRequirements } from "../cursorless/lib-engine/processTargets/modifiers/scopeHandlers/scopeHandler.types";
import { TokenTarget } from "../cursorless/lib-engine/processTargets/targets";
import { WindowEditor } from "./windowEditor";

/**
 * Cursorless's "link" (scope type `url`) on the window's page: the whole text
 * of the link or button a word sits in, the control `follow` presses. A page's
 * link shows a name, not its address, and an address such as staging:8300 has
 * no dot for Cursorless's address pattern to find, so the pattern alone would
 * refuse both (docs/talon-door.md). Words in no link or button, and every text
 * box, keep Cursorless's own pattern, as in VS Code.
 */
export class WindowLinkScopeHandler extends BaseScopeHandler {
  readonly iterationScopeType: ScopeType = { type: "line" };
  protected readonly isHierarchical = false;
  private readonly addresses: UrlScopeHandler;

  constructor(
    scopeHandlerFactory: ScopeHandlerFactory,
    readonly scopeType: ScopeType,
    languageId: string,
  ) {
    super();
    this.addresses = new UrlScopeHandler(scopeHandlerFactory, scopeType, languageId);
  }

  protected *generateScopeCandidates(
    editor: TextEditor,
    position: Position,
    direction: Direction,
    hints: ScopeIteratorRequirements,
  ): Iterable<TargetScope> {
    if (!(editor instanceof WindowEditor)) {
      yield* this.addresses.generateScopes(editor, position, direction, hints);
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

  /**
   * Every link of the page in document order: each run of lines that sit in
   * one control is one link, from its first word to its last, and an address
   * Cursorless's pattern finds in a line that sits in none is another.
   */
  private pageScopes(editor: WindowEditor): TargetScope[] {
    const { document } = editor;
    const controls = Array.from({ length: document.lineCount }, (_, line) =>
      editor.controlOf(line),
    );
    const scopes: TargetScope[] = [];
    for (let first = 0; first < controls.length; first++) {
      const control = controls[first];
      if (!control) continue;
      let last = first;
      while (controls[last + 1] === control) last += 1;
      const head = document.lineAt(first).text;
      const tail = document.lineAt(last).text;
      const range = new Range(
        new Position(first, head.length - head.trimStart().length),
        new Position(last, tail.trimEnd().length),
      );
      scopes.push({
        editor,
        domain: range,
        getTargets: (isReversed) => [new TokenTarget({ editor, contentRange: range, isReversed })],
      });
      first = last;
    }
    for (const scope of this.addresses.generateScopes(editor, document.range.start, "forward"))
      if (!controls[scope.domain.start.line]) scopes.push(scope);
    return scopes.sort((a, b) => a.domain.start.compareTo(b.domain.start));
  }
}

/** The window's own scope handlers, which the engine asks before its own (`engineHost.ts`). */
export const windowScopeHandlers: HostScopeHandlers = (scopeType, languageId, factory) =>
  scopeType.type === "url" ? new WindowLinkScopeHandler(factory, scopeType, languageId) : undefined;
