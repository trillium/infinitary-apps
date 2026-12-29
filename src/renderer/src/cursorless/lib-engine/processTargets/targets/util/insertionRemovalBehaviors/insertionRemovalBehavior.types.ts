import type { Range } from "../../../../../lib-common/index";
import type { Target } from "../../../../typings/target.types";

export interface InsertionRemovalBehavior {
  getLeadingDelimiterTarget(): Target | undefined;
  getTrailingDelimiterTarget(): Target | undefined;
  getRemovalRange(): Range;
  insertionDelimiter: string | undefined;
}
