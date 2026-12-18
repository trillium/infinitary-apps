import { open, stat } from "node:fs/promises";
import {
  LOG_HOST_LINE_MAX,
  LOG_HOST_LINES_DEFAULT,
  LOG_HOST_LINES_MAX,
  LOG_HOST_TAIL_BYTES,
  type LogHostAnswer,
} from "@shared/logLinks";
import { redactLogText } from "@shared/webView";
import { redactObserveText } from "../observe/redact";

/**
 * The run's own output, read from its end for the log page (docs/web-view.md,
 * "The log page"): at most `LOG_HOST_TAIL_BYTES` of the file, the newest
 * `lines` lines, each cut, hidden if it is a timing line unless asked, and
 * redacted twice: the observe redaction for credentials and the system prompt,
 * and the web view's for its own token and long key-like runs.
 */
export async function readHostLog(options: {
  /** The file the run writes, or null where it writes none. */
  file: string | null;
  /** Said when there is no file: where this run's output goes. */
  noFileNote: string;
  lines?: number;
  timing?: boolean;
  /** The web view's run token, redacted by value. */
  token?: string;
}): Promise<LogHostAnswer> {
  if (!options.file) return { lines: [], note: options.noFileNote, truncated: false };
  const want = Math.min(Math.max(options.lines ?? LOG_HOST_LINES_DEFAULT, 1), LOG_HOST_LINES_MAX);
  let text: string;
  let cut = false;
  try {
    const { size } = await stat(options.file);
    const length = Math.min(size, LOG_HOST_TAIL_BYTES);
    cut = size > length;
    const handle = await open(options.file, "r");
    try {
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, size - length);
      text = buffer.toString("utf8");
    } finally {
      await handle.close();
    }
  } catch {
    return { lines: [], note: options.noFileNote, truncated: false };
  }
  const all = text.split(/\r?\n/);
  // A read that starts mid-file starts mid-line: drop the part line.
  if (cut) all.shift();
  const kept: string[] = [];
  for (let i = all.length - 1; i >= 0 && kept.length < want; i--) {
    const raw = all[i] as string;
    if (raw === "") continue;
    if (!options.timing && raw.includes("[ticker]")) continue;
    kept.push(redactLogText(redactObserveText(raw.slice(0, LOG_HOST_LINE_MAX)), options.token));
  }
  kept.reverse();
  return { lines: kept, note: null, truncated: cut || kept.length >= want };
}
