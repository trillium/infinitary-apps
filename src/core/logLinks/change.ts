import {
  LOG_LINK_KEY_PARAM,
  LOG_PAGE_PATH,
  type LogLinkChange,
  type LogLinkChangeResult,
} from "@shared/logLinks";
import type { LogLinkStore } from "./store";

/**
 * Answers `inf:log-links:change` on the computer that keeps the links: it builds
 * the whole address from where its own web view serves the page (`page`), so
 * a link made from any window opens on the computer that holds it.
 */
export function changeLogLinks(
  links: Pick<LogLinkStore, "make" | "end" | "view">,
  page: string | null,
  change: LogLinkChange,
): LogLinkChangeResult {
  if ("end" in change) {
    links.end(change.end.id);
    return { view: links.view(page), link: null };
  }
  // A link no page can open is never made: the key would leave with nowhere to go.
  if (page === null) throw new Error("The web view is off, so a log link has no page to open.");
  const { key } = links.make(change.make.name);
  return {
    view: links.view(page),
    link: `http://${page}${LOG_PAGE_PATH}#${LOG_LINK_KEY_PARAM}=${key}`,
  };
}
