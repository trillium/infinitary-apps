import type { ScopeType } from "../../lib-common/index";
import { camelCaseToAllDown, scopeReferences } from "../../lib-common/index";

export function scopeTypeToString(scopeType: ScopeType): string {
  if (scopeType.type === "surroundingPair") {
    return `Matching pair of ${camelCaseToAllDown(scopeType.delimiter)}`;
  }

  if (scopeType.type === "customRegex") {
    return `Regex \`${scopeType.regex}\``;
  }

  return scopeReferences[scopeType.type].name;
}
