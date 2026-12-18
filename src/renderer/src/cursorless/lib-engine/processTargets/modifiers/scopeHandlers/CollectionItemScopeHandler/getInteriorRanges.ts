import { Position } from "../../../../../lib-common/index";
import type {
  Range,
  SurroundingPairName,
  TextEditor,
} from "../../../../../lib-common/index";
import type { ScopeHandlerFactory } from "../ScopeHandlerFactory";

export function getInteriorRanges(
  scopeHandlerFactory: ScopeHandlerFactory,
  languageId: string,
  editor: TextEditor,
  delimiter: SurroundingPairName,
): { range: Range }[] {
  const scopeHandler = scopeHandlerFactory.create(
    {
      type: "surroundingPairInterior",
      delimiter,
    },
    languageId,
  );

  return Array.from(
    scopeHandler.generateScopes(editor, new Position(0, 0), "forward", {
      containment: undefined,
      skipAncestorScopes: false,
      includeDescendantScopes: true,
    }),
    (scope) => ({ range: scope.domain }),
  );
}
