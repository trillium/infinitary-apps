import { FACT_GAP } from "@shared/factGap";
import { formatTime } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import {
  LOG_CONVERSATION_LIMIT_DEFAULT,
  LOG_CONVERSATION_PATH,
  LOG_HOST_LINES_DEFAULT,
  LOG_HOST_PATH,
  LOG_LINK_KEY_PARAM,
  LOG_PASS_PARAM,
  LOG_PASS_PATH,
  type LogConversationAnswer,
  type LogEntry,
  type LogHostAnswer,
  type LogPassAnswer,
} from "@shared/logLinks";

/** Where this browser keeps the key, for this address alone: local storage is per origin. */
export const LOG_KEY_STORAGE = "infinitary-log-key";

/** How often the shown tab asks again. */
export const LOG_POLL_MS = 2000;

type Tab = "conversation" | "host";

export type LogPageDeps = {
  doc: Document;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  fetch: typeof fetch;
  history: Pick<History, "replaceState">;
  location: Pick<Location, "hash" | "pathname" | "search">;
};

/**
 * Takes the key a link carries out of the address and into this browser's
 * storage, so it is neither in the address bar nor in history, and answers the
 * key in storage, if any. It is sent only as the bearer header.
 */
export function takeKey(
  deps: Pick<LogPageDeps, "storage" | "history" | "location">,
): string | null {
  const fragment = new URLSearchParams(deps.location.hash.replace(/^#/, ""));
  const given = fragment.get(LOG_LINK_KEY_PARAM);
  if (given) {
    deps.storage.setItem(LOG_KEY_STORAGE, given);
    deps.history.replaceState(null, "", deps.location.pathname + deps.location.search);
  }
  return deps.storage.getItem(LOG_KEY_STORAGE);
}

/** Takes a one-time pass out of the address, so a reload never presents it twice. */
export function takePass(deps: Pick<LogPageDeps, "history" | "location">): string | null {
  const given = new URLSearchParams(deps.location.hash.replace(/^#/, "")).get(LOG_PASS_PARAM);
  if (given) deps.history.replaceState(null, "", deps.location.pathname + deps.location.search);
  return given;
}

const KIND_WORDS: Record<string, () => string> = {
  user: m.settingsLogPageKindUser,
  assistant: m.settingsLogPageKindAssistant,
  tool: m.settingsLogPageKindTool,
  error: m.settingsLogPageKindError,
  op: m.settingsLogPageKindOp,
  context: m.settingsLogPageKindContext,
  compaction: m.settingsLogPageKindCompaction,
};

/** Starts the page on a document: reads, draws and polls until a refusal ends the link. */
export function startLogPage(deps: LogPageDeps): { stop: () => void } {
  const { doc } = deps;
  const $ = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
  const tabs: Record<Tab, HTMLButtonElement> = {
    conversation: $("tab-conversation"),
    host: $("tab-host"),
  };
  const rows = $<HTMLOListElement>("log-rows");
  const scroll = $<HTMLElement>("log-scroll");
  const filter = $<HTMLInputElement>("log-filter");
  const message = $<HTMLElement>("log-message");
  const older = $<HTMLButtonElement>("log-older");
  const timing = $<HTMLInputElement>("log-timing");
  const live = $<HTMLElement>("log-live");

  doc.title = m.settingsLogPageTitle();
  $("log-title").textContent = m.settingsLogPageTitle();
  $("log-live-word").textContent = m.settingsLogPageOffline();
  tabs.conversation.textContent = m.settingsLogPageTabConversation();
  tabs.host.textContent = m.settingsLogPageTabHost();
  filter.placeholder = m.settingsLogPageFilter();
  filter.setAttribute("aria-label", m.settingsLogPageFilter());
  $("log-timing-word").textContent = m.settingsLogPageTiming();
  older.textContent = m.settingsLogPageOlder();
  $("log-keys").textContent = m.settingsLogPageKeys();

  let pass = takePass(deps);
  let key = takeKey(deps);
  /** The one swap under way: a second would find the pass used and end a link just made. */
  let swapping: Promise<void> | null = null;
  let passRefused = false;
  let tab: Tab = "conversation";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let entries = new Map<number, LogEntry>();
  let cursor: string | null = null;
  let hostLines: string[] = [];
  /** What the rows on screen show, so a poll that brings nothing new leaves them, and any selection in them, alone. */
  let drawn = "";
  /** Counts polls; one that finds a newer started while it read is stale, draws nothing and does not re-arm, so switching tabs never multiplies the loop. */
  let generation = 0;

  const say = (text: string | null) => {
    message.hidden = text === null;
    message.textContent = text ?? "";
  };
  const setLive = (state: "on" | "off" | "error") => {
    live.dataset.state = state;
    $("log-live-word").textContent =
      state === "on" ? m.settingsLogPageLive() : m.settingsLogPageOffline();
  };

  /** Trades the pass for this browser's own link, which replaces any it kept; a refused pass leaves that one in use. */
  async function swap(presented: string): Promise<void> {
    const response = await deps.fetch(LOG_PASS_PATH, {
      method: "POST",
      // i18n-exempt: the HTTP header value, never shown
      headers: { authorization: `Bearer ${presented}` },
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (response.status === 401) passRefused = true;
    // i18n-exempt: an error message no catch shows; the page draws only its catalog words
    else if (!response.ok) throw new Error(`status ${response.status}`);
    else {
      key = ((await response.json()) as LogPassAnswer).key;
      deps.storage.setItem(LOG_KEY_STORAGE, key);
    }
    pass = null;
  }

  async function get<T>(path: string, query: Record<string, string>): Promise<T | null> {
    if (key === null) return null;
    const response = await deps.fetch(`${path}?${new URLSearchParams(query)}`, {
      // i18n-exempt: the HTTP header value, never shown
      headers: { authorization: `Bearer ${key}` },
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (response.status === 401) {
      // The key is no use: forget it, so a refused link is not tried again.
      deps.storage.removeItem(LOG_KEY_STORAGE);
      key = null;
      return null;
    }
    // i18n-exempt: an error message no catch shows; the page draws only its catalog words
    if (response.status === 404) throw new Error("not offered");
    if (!response.ok) throw new Error(`status ${response.status}`);
    return (await response.json()) as T;
  }

  const nearBottom = () => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 48;

  function draw(): void {
    const needle = filter.value.trim().toLowerCase();
    const shownNow =
      tab === "conversation" ? [...entries.values()].sort((a, b) => a.n - b.n) : hostLines;
    const last = shownNow[shownNow.length - 1];
    const seen = [
      tab,
      needle,
      cursor === null,
      shownNow.length,
      typeof last === "string" ? last : last ? `${last.n}:${last.at}:${last.text.length}` : "",
      typeof shownNow[0] === "string" ? shownNow[0] : (shownNow[0] as LogEntry | undefined)?.n,
    ].join("\u0000");
    if (seen === drawn) return;
    drawn = seen;
    const stick = nearBottom();
    rows.textContent = "";
    if (tab === "conversation") {
      for (const entry of shownNow as LogEntry[]) {
        const label = entry.toolName
          ? `${KIND_WORDS[entry.kind]?.() ?? entry.kind}${FACT_GAP}${entry.toolName}`
          : (KIND_WORDS[entry.kind]?.() ?? entry.kind);
        if (needle && !`${label} ${entry.text}`.toLowerCase().includes(needle)) continue;
        const row = doc.createElement("li");
        row.className = "log-row";
        row.dataset.kind = entry.kind;
        if (entry.isError) row.dataset.error = "1";
        const at = doc.createElement("time");
        at.textContent = formatTime(entry.at);
        const kind = doc.createElement("span");
        kind.className = "log-kind";
        kind.textContent = label;
        const text = doc.createElement("pre");
        text.className = "log-text";
        text.textContent = entry.text;
        row.append(at, kind, text);
        rows.append(row);
      }
      older.hidden = cursor === null;
    } else {
      older.hidden = true;
      for (const line of shownNow as string[]) {
        if (needle && !line.toLowerCase().includes(needle)) continue;
        const row = doc.createElement("li");
        row.className = "log-row";
        row.dataset.host = "1";
        const text = doc.createElement("pre");
        text.className = "log-text";
        text.textContent = line;
        row.append(text);
        rows.append(row);
      }
    }
    if (stick) scroll.scrollTop = scroll.scrollHeight;
  }

  function ended(): void {
    setLive("off");
    say(passRefused ? m.settingsLogPagePassUsed() : m.settingsLogPageNeedsLink());
    rows.textContent = "";
    drawn = "";
    older.hidden = true;
  }

  async function poll(): Promise<void> {
    // A hidden tab asks nothing: each conversation read goes over the whole transcript. Coming back asks at once.
    // One that holds a pass still swaps it and reads once, since a browser may open the page behind another tab and the pass soon ends.
    if (stopped || (doc.hidden && pass === null)) return;
    const mine = ++generation;
    try {
      if (pass !== null) {
        swapping ??= swap(pass).finally(() => {
          swapping = null;
        });
        await swapping;
        if (stopped || mine !== generation) return;
      }
      if (key === null) return ended();
      if (tab === "conversation") {
        const answer = await get<LogConversationAnswer>(LOG_CONVERSATION_PATH, {
          limit: String(LOG_CONVERSATION_LIMIT_DEFAULT),
        });
        if (mine !== generation) return;
        if (answer === null) return ended();
        // Entries count from the oldest, so a shorter conversation than the one drawn was compacted: start again.
        if (entries.size > 0 && answer.total < Math.max(...entries.keys()) + 1) {
          entries = new Map();
          cursor = null;
        }
        const first = entries.size === 0;
        for (const entry of answer.entries) entries.set(entry.n, entry);
        if (first) cursor = answer.cursor;
        say(entries.size === 0 ? m.settingsLogPageEmpty() : null);
      } else {
        const answer = await get<LogHostAnswer>(LOG_HOST_PATH, {
          lines: String(LOG_HOST_LINES_DEFAULT),
          timing: timing.checked ? "1" : "0",
        });
        if (mine !== generation) return;
        if (answer === null) return ended();
        hostLines = answer.lines;
        say(
          answer.note === "no-file"
            ? m.settingsLogPageNoFile()
            : answer.note === "unreadable"
              ? m.settingsLogPageUnreadable()
              : answer.lines.length === 0
                ? m.settingsLogPageEmpty()
                : null,
        );
      }
      setLive("on");
      draw();
    } catch {
      if (mine !== generation) return;
      // A conversation the build does not offer, or a read that failed: say so and keep asking.
      setLive("error");
      if (tab === "conversation" && pass === null) say(m.settingsLogPageNoConversation());
    }
    if (!stopped) timer = setTimeout(() => void poll(), LOG_POLL_MS);
  }

  function show(next: Tab): void {
    tab = next;
    for (const [name, button] of Object.entries(tabs))
      button.setAttribute("aria-selected", String(name === next));
    $("log-timing-label").hidden = next !== "host";
    say(null);
    rows.textContent = "";
    drawn = "";
    if (timer) clearTimeout(timer);
    if (next === "host") hostLines = [];
    void poll();
  }

  tabs.conversation.addEventListener("click", () => show("conversation"));
  tabs.host.addEventListener("click", () => show("host"));
  filter.addEventListener("input", draw);
  timing.addEventListener("change", () => show("host"));
  older.addEventListener("click", () => {
    if (cursor === null) return;
    const before = cursor;
    void get<LogConversationAnswer>(LOG_CONVERSATION_PATH, {
      before,
      limit: String(LOG_CONVERSATION_LIMIT_DEFAULT),
    })
      .then((answer) => {
        if (answer === null) return ended();
        const height = scroll.scrollHeight;
        for (const entry of answer.entries) entries.set(entry.n, entry);
        cursor = answer.cursor;
        draw();
        // Keep what was being read where it was, as the older entries open above it.
        scroll.scrollTop = scroll.scrollHeight - height;
      })
      .catch(() => setLive("error"));
  });
  const onKey = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape" && doc.activeElement === filter) return void filter.blur();
    const typing =
      doc.activeElement instanceof HTMLInputElement && doc.activeElement.type !== "checkbox";
    if (typing) return;
    if (event.key === "1") show("conversation");
    else if (event.key === "2") show("host");
    else if (event.key === "/") {
      event.preventDefault();
      filter.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      scroll.scrollTop = scroll.scrollHeight;
    } else return;
  };
  doc.addEventListener("keydown", onKey);
  const onVisible = () => {
    if (doc.hidden || stopped) return;
    if (timer) clearTimeout(timer);
    void poll();
  };
  doc.addEventListener("visibilitychange", onVisible);

  void poll();
  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      doc.removeEventListener("keydown", onKey);
      doc.removeEventListener("visibilitychange", onVisible);
    },
  };
}
