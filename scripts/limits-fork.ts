/**
 * The fork's own rows of the limits ledger (scripts/limits.ts): each file here
 * is one upstream does not have or declares no limit in, so upstream's ledger
 * merges without meeting them. A limit the fork adds to a file upstream's
 * ledger already names stays in that file's row there, since a second row for
 * one file would replace the first.
 */
import type { LimitEntry } from "./limits.ts";

type Rests = Record<"record" | "outside" | "physical", (way: string) => LimitEntry>;

/** Takes the ledger's own words for a fact: reading them from limits.ts would meet them before that file has set them. */
export const forkLimits = ({ record, outside, physical }: Rests): Record<string, Record<string, LimitEntry>> => ({
  // One batch call's answer travels back through the connector's door (docs/connector.md, "Many cards in one call").
  "src/core/connector/batchTools.ts": {
    BATCH_MAX: physical(
      "a longer list is refused naming 50, and nothing is read or pressed; the program sends the rest in another call",
    ),
  },
  // Talon's command-server protocol (docs/talon-door.md): the client writes the request and reads the answer within its own timeout.
  "src/main/commandServer/commandServerIo.ts": {
    REQUEST_MAX_AGE_MS: outside(
      "a request file older than 3 seconds is answered with its uuid and the reason, and nothing runs; Talon sends the command again, which writes a fresh file",
    ),
  },
  "src/main/commandServer/commandServerDoor.ts": {
    CLIPBOARD_MAX_CHARS: physical(
      "a paste of a longer clipboard is answered with words saying it is too long, and nothing is pasted; the ask the page answers holds at most this many characters",
    ),
  },
  // The bot comment screen (docs/forge.md, "Comments on a pull request").
  "src/core/decisions/botCommentScreen.ts": {
    LIMIT: physical(
      "a longer comment goes to the model with its first 7,500 and last 2,500 characters and a mark where the middle is left out, so a review's closing summary still shows",
    ),
  },
  // The stale card check (docs/stale-cards.md).
  "src/shared/staleCards.ts": {
    STALE_DETAIL_LIMIT: physical(
      "the captain's words, or a card's title and button, go to the model as their first 300 characters with a mark where the rest is left out",
    ),
  },
  "src/core/decisions/staleCardCheck.ts": {
    STALE_WORDS_LIMIT: physical(
      "a longer card goes to the model with its first 3,000 and last 1,000 characters and a mark where the middle is left out, so its closing question still shows",
    ),
  },
  // The morning note digest (docs/card-threads.md, "The morning digest").
  "src/core/decisions/fork_noteDigest.ts": {
    NOTE_WORDS_LIMIT: physical(
      "the question reads the note's head and tail with ... between; the digest keeps its whole words, and a note read as unclear stays open",
    ),
  },
  // The interaction trail (docs/interaction-trail.md): what one side keeps on
  // disk, what one record holds, and what an export carries.
  "src/core/interactionTrail/trailLog.ts": {
    TRAIL_LOG_MAX_BYTES: physical(
      "the full file moves aside and the trail goes on; an export reads both files, so only the oldest records past twice 2 MiB are gone",
    ),
  },
  // The log of slow calls (docs/fork_slow-calls.md): what stays on disk, in
  // memory and on the log page.
  "src/core/fork_slowCallLog.ts": {
    MAX_BYTES: physical(
      "the full file moves aside and the log goes on; only lines past twice 2 MiB are gone, and a slow function writes its line again",
    ),
  },
  "src/shared/fork_slowCalls.ts": {
    SLOW_CALL_LIMITS: physical("the setting's own choices; the person picks another, or none, in Settings"),
    HELD_MAX: physical(
      "a process nobody reads slow calls from stops timing once it holds 200, so they never pile up in its memory; the function that waited on it is timed where it is read",
    ),
    INSIDE_MAX: physical(
      "the oldest of 64 logged calls is forgotten, so a caller still running round more than that is logged with their time as its own",
    ),
  },
  // A card's screen step (docs/card-authoring.md, "A card for the captain's screen").
  "src/shared/fork_screenStep.ts": {
    SCREEN_STEP_WHERE_MAX: physical(
      "a longer place is refused naming this length; the author writes the computer's own name, task browser or phone",
    ),
    SCREEN_STEP_OPEN_MAX: physical(
      "a longer address or command is refused naming this length; the author puts a long command in a file and opens that",
    ),
    SCREEN_STEP_WHY_MAX: physical(
      "a longer line is refused naming this length; the author keeps it to one sentence",
    ),
  },
  "src/shared/recommendationTool.ts": {
    RECOMMENDATION_MAX_BYTES: physical(
      "a longer answer counts as a failed one and the usual ranking decides; the tool answers a shorter list",
    ),
  },
  "src/shared/interactionTrail.ts": {
    TRAIL_EXPORT_MAX_RECORDS: physical(
      "an export holds the newest 4,000 records of both sides together; export again soon after the press to keep it",
    ),
    TRAIL_MESSAGE_MAX: physical("a longer message is cut at 500 characters, its start kept"),
    TRAIL_STACK_MAX: physical("a longer stack is cut at 4,000 characters, its innermost frames kept"),
  },
  // The connected programs' card search (docs/connector.md, "Searching cards").
  "src/shared/cardSearch.ts": {
    CARD_SEARCH_LIMIT_MAX: physical("a page holds 80 cards; next_cursor reads the next page"),
  },
  "src/core/storage/cardFilter.ts": {
    CARD_FILTER_DEPTH_MAX: physical("refused in words naming the group that is too deep; write it with fewer groups"),
    CARD_FILTER_CONDITIONS_MAX: physical("refused in words naming the number; split the filter into more than one search"),
  },
  // The captain's ask for gather_cards (docs/card-pages.md): 1 to 12 cards, a title of at most 64 characters, a one-line why.
  "src/shared/cardPages.ts": {
    CARD_PAGE_MAX_CARDS: record("gather the cards in more than one page, one per call"),
    CARD_PAGE_TITLE_MAX: record("the refusal names the length; give a shorter title"),
    CARD_PAGE_WHY_MAX: record("the refusal names the length; say it in one shorter line"),
  },
  "src/shared/accountUseWhen.ts": {
    USE_WHEN_MAX_CONDITIONS: physical(
      "a rule saved with more than 8 conditions is refused, never cut, so the saved rule is the one the person made; the person splits the rule or drops a condition",
    ),
    USE_WHEN_MAX_AGENTS: physical(
      "an agent cap above 20 is refused, never cut; the cap is a count of agents on one subscription, which its provider's own limits keep far below this",
    ),
  },
  "src/shared/hats.ts": {
    HAT_SCAN_LIMIT: physical(
      "a window showing more lines of text than this leaves the later lines bare; scroll or open a smaller view",
    ),
  },
  // One answer a card's page sends the window for the card mini-map (docs/renderer.md, "The card mini-map").
  "src/shared/plugins/fork_frameMapSketch.ts": {
    FRAME_MAP_SHAPES_MAX: physical(
      "none yet: a page past 8,000 shapes sends its first ones in reading order, so the map draws the rest of it blank; the card itself is whole",
    ),
    FRAME_MAP_COLORS_MAX: physical(
      "none yet: shapes in a color past the page's 256th are left off the map; the card itself is whole",
    ),
    FRAME_MAP_NAMES_MAX: physical(
      "none yet: the map names the page's first 64 sections; scroll or Find in this card reaches the rest",
    ),
    FRAME_MAP_NAME_MAX: physical(
      "a longer heading shows its first 60 characters on the map; the heading is whole in the card",
    ),
    FRAME_MAP_EXTENT_MAX: physical(
      "a sketch reaching past a million pixels is refused and the map draws without that page; no card body comes near it",
    ),
    FRAME_MAP_LEVEL_MAX: physical(
      "a sketch naming a level past 5 is refused and the map draws without that page; the bridge names only h1 to h4 and a folded section's line",
    ),
  },
  // The captain's bounds for a paced automation on SCR-629: "floor 15m, ceiling 4h", the heartbeat's own interval.
  "src/core/orchestrator/quietPace.ts": {
    PACE_FLOOR_MINUTES: {
      rests: "consent",
      way: "a run that is not quiet puts the rule back here; the captain or the first mate on their word turns pacing off and sets any interval of 15 minutes or more",
    },
    PACE_CEILING_MINUTES: {
      rests: "consent",
      way: "a quiet rule stays here and keeps running; the first run that finds news puts it back to 15 minutes, and turning pacing off keeps any interval the captain sets",
    },
  },
  "src/core/connector/answerServer.ts": {
    FORM_MAX_BYTES: physical(
      "a press over 64 KiB is refused with a 400 and nothing is sent; a form's questions and words are far smaller, so send fewer words",
    ),
  },
  "src/core/axi/httpCommands.ts": {
    HTTP_COMMAND_MAX_BYTES: physical(
      "answered 413 in words naming 1 MiB, the bound the launcher's arguments keep; send a smaller request",
    ),
  },
  "src/core/claude/setupTokens.ts": {
    DESCRIPTOR_CLIENT_FLOOR: outside(
      "a file token is refused; install Claude Code 2.1.337 or newer, the client confirmed to read descriptor 3",
    ),
  },
  "src/core/claude/claudeSetupToken.ts": {
    MAX_OUTPUT_BYTES: physical(
      "the program's printout is refused and reads as no token; the person names a program that prints only the token",
    ),
  },
  "src/core/quota/claudeQuotaSource.ts": {
    QUOTA_SOURCE_MAX_BYTES: physical(
      "the file or the program's printout is refused and the row says it could not be read; the person keeps the reading to a few hundred bytes",
    ),
  },
  "src/core/runbooks/runbooks.ts": {
    RUNBOOK_FILES_MAX: physical("the viewer lists the first 200 files; open the rest from the folder"),
    RUNBOOK_FILE_TEXT_MAX: physical("a file past 256 KB is listed without its text; open it from the folder"),
  },
  "src/main/webView/webView.ts": {
    MAX_CLIENTS: physical("a ninth page is refused with a 503; close one and open it again"),
    MAX_FRAME_BYTES: physical("a larger frame closes that page's socket; send a smaller request"),
    MAX_WAITING_BYTES: physical("a page that reads nothing is disconnected; it reloads by itself when it is back"),
    LOG_BUDGET: physical("the rest of a page's lines in that window are dropped and counted in one line; read them again with ?refresh=1"),
  },
  "src/main/toolActivity/feedServer.ts": {
    STREAMS_MAX: physical("one more page following the stream is answered 503; it reads /live/recent every 2 seconds instead"),
  },
  "src/shared/logLinks.ts": {
    LOG_LINK_NAME_MAX: physical("a longer device name is refused; use a shorter one"),
    LOG_CONVERSATION_LIMIT_MAX: physical("a larger limit is cut to this many entries; page back with the cursor"),
    LOG_CONVERSATION_LIMIT_DEFAULT: physical("the page asks for more entries, or pages back with the cursor"),
    LOG_HOST_LINES_MAX: physical("a larger count is cut to this many lines; read the file itself for more"),
    LOG_HOST_LINE_MAX: physical("a longer line is cut at this length; the file keeps it whole"),
  },
  "src/shared/webView.ts": {
    WEB_VIEW_LOG_TEXT_MAX: physical("a longer logged line is cut at this length"),
  },
  "src/shared/cardDiagram.ts": {
    DIAGRAM_MAX_WIDTH: record(
      "a full-width card figure is 750 units, and wider type would draw under 11 px; give boxes a smaller width, place them in rows or split the figure, as the refusal says",
    ),
    DIAGRAM_TALL_MAX_WIDTH: record(
      "a phone column is 288 units on a 360 dp phone, and wider type would draw under 11 px; shorten the wire labels or titles or split the figure, as the refusal says",
    ),
    MAX_BOX_LINES: record(
      "the approved plan gives a box a title and up to six lines; put the rest in the card's own words or split the box, as the refusal says",
    ),
  },
  "src/shared/glimmervoidLayout/vendor/spatial-grid-core.ts": {
    MAX_CELLS_PER_RECT: physical(
      "a rect spanning more than 256 grid cells is kept on an overflow list instead of in every cell; the answer is the same, only slower",
    ),
  },
  "src/shared/glimmervoidLayout/vendor/whiteboard-nudge-core.ts": {
    MIN_TRACK_SPACING: physical(
      "wires sharing a lane are spread only when they can sit at least 2 pixels apart; a lane too tight keeps them together",
    ),
  },
  "src/shared/glimmervoidLayout/vendor/whiteboard-route-core.ts": {
    MAX_WIRES_FOR_LOCAL_ROUTING: physical(
      "past 200 changed wires the router routes the whole diagram again instead of reusing remembered routes; the drawing is the same, only slower",
    ),
    MAX_AREA_WINDOW_SOLIDS: physical(
      "a window holding more than 3000 boxes is not searched with boxes as hard walls; the router falls through to a wider window and then to soft boxes",
    ),
    MAX_RECTS_FOR_DIRECT_SCAN: physical(
      "past 64 changed rects the router finds the touched wire pieces with a sweep instead of a pairwise scan; the answer is the same, only faster",
    ),
  },
  "src/shared/glimmervoidLayout/vendor/whiteboard-visibility-core.ts": {
    MAX_RAY_BLOCKER_PAIRS_FOR_SCAN: physical(
      "past 4096 ray and blocker pairs the router finds the first blocker with a sweep instead of a pairwise scan; the answer is the same, only faster",
    ),
  },
  "src/shared/plugins/canvas.ts": {
    CANVAS_WIDTH_MIN: record("none needed: the host stamps its card's own Mac width; a stamp outside the range is refused and the card opens as it was"),
    CANVAS_WIDTH_MAX: record("none needed: the host stamps its card's own Mac width, which no card draws wider than a full card"),
    CANVAS_ZOOM_MIN: physical("the keys stop zooming out; the phone's own pinch goes on"),
    CANVAS_ZOOM_MAX: physical("the keys stop zooming in; the phone's own pinch goes on"),
  },
});

export const forkBaseline: Record<string, Record<string, string>> = {
  "src/shared/glimmervoidLayout/vendor/whiteboard-nudge-core.ts": {
    MAX_GAP_REACH: "a shared lane is nudged only within 160 pixels of its line; the wire stays where the router put it",
  },
  "src/shared/glimmervoidLayout/vendor/whiteboard-route-core.ts": {
    MAX_BENDS: "a wire bent more than 6 times is warned in words naming its bend count; move the boxes or give the wire a side",
    SIDE_PORT_MAX_DROP: "a side's first wire port sits at most 31 pixels below the top of a tall box; a taller box still takes its wires",
  },
  "src/shared/glimmervoidLayout/layout.ts": {
    TALL_MIN_SIDE_BY_SIDE_WIDTH: "a top-to-bottom drawing puts a level's steps side by side only when each gets 120 units, the approved plan's number for a readable box, and stacks them otherwise",
    TITLE_FIT_WIDTH_MAX: "the warning for a cut title names a fitting width up to 960; past that it says only that the title is cut, so shorten it",
  },
  "src/shared/glimmervoidLayout/types.ts": {
    WHITEBOARD_LIMITS: "past 20 warnings the list ends with a count of the rest; fix the first and draw again",
  },
};
