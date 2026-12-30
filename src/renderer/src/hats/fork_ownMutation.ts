/**
 * Whether a mutation is the hats' own: the overlay drawing its hats, or the
 * scanner's measuring copy of a text box. Other observers of the page ignore
 * it, since a scan adds and removes these copies without anything the person
 * sees changing.
 */
export function isHatsOwnMutation(record: MutationRecord): boolean {
  const own = (node: Node) =>
    node instanceof Element &&
    (node.hasAttribute("data-hats-overlay") || node.hasAttribute("data-hats-mirror"));
  const inside = (node: Node) =>
    (node instanceof Element ? node : node.parentElement)?.closest(
      "[data-hats-overlay], [data-hats-mirror]",
    ) != null;
  return (
    inside(record.target) ||
    (record.target === document.body &&
      // An attribute record adds and removes no nodes, which would pass `every` on its own.
      record.type === "childList" &&
      [...record.addedNodes, ...record.removedNodes].every(own))
  );
}
