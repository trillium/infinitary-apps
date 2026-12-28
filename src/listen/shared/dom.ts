import { ELEMENT_TYPES } from "@shared/cardHeadings";
import type { parseDocument } from "htmlparser2";

/** A node of a parsed card body, and the elements among them, as htmlparser2 builds them. */
export type AnyNode = ReturnType<typeof parseDocument>["children"][number];
export type Element = Extract<AnyNode, { attribs: Record<string, string> }>;

export function isElement(node: AnyNode): node is Element {
  return ELEMENT_TYPES.has(node.type);
}
