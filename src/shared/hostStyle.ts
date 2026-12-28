/**
 * The attribute on the one style element the host writes inside a diagram's figure
 * (`drawCardDiagrams`, ./cardDiagram): its size rule, not a style sheet the author
 * brought. The emit boundary refuses an author-written one, so only the host's carries it.
 */
export const HOST_STYLE_ATTRIBUTE = "data-inf-host-style";

/** The exact opening tag the host writes; `isPreviewBody` ignores a style that starts with it. */
export const HOST_STYLE_OPENING = `<style ${HOST_STYLE_ATTRIBUTE}>`;

/** A style tag that names the attribute in any case or place, which the emit boundary refuses. */
export const HOST_STYLE_AUTHORED = new RegExp(`<style\\b[^>]*${HOST_STYLE_ATTRIBUTE}`, "i");
