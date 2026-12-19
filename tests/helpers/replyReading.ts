import type { Core } from "@core/index";
import { seedTask } from "@core/tasks/seedTask";
import type { FmEvent } from "@shared/events";
import type { TaskService } from "../../src/core/tasks/taskService";
import { plainProblem } from "../../src/shared/plainProblem";

/** The existing multiline reply fixture, copied from the captain's INF-1102 screenshot. */
export const REPLY_NOTE_WORDS = [
  "I've started a read-only crewmate to check the Mac mini. It's looking at:",
  "- which Linux checks your project runs today;",
  "- whether the Mac mini has room alongside the Mac checks;",
  "- the security risk of running other people's pull request code.",
  "It won't change anything on the Mac mini.",
].join("\n");

/** INF-2218's actual request, long enough to exercise the accepted two-line question fold. */
export const REPLY_READING_QUESTION =
  "also, can we improve the UI of the card that pops open when clicking on these bubbles? the card should probably render something that looks more like chat messages. give me a few prototype options to choose between";

/**
 * The first mate's answer on the harbour chart's thread (INF-7045's plan, part 2): it names the survey's page as
 * words, which the thread links, and an older public http page, which the opener refuses and the thread keeps as words.
 */
const THREAD_ADDRESS = "https://www.charts.noaa.gov/ChartCatalog/";
const THREAD_WORDS = {
  threadAnswer: `I kept your harbour reply with this chart. Its survey is at ${THREAD_ADDRESS}, and the older copy at http://www.charts.noaa.gov/old.`,
  threadAddress: THREAD_ADDRESS,
};

/**
 * The answer on the chart's thread once it also names two cards the home keeps by their ids, one on the stage and one
 * ended, and a card id no card has. The home's thread-answer command posts it as the answer to the captain's reply, and
 * the first mate's closing words before it left that reply open.
 */
export function threadWordsFor(cardId: string, core: Core) {
  const endedId = endedCardFor(core);
  return {
    ...THREAD_WORDS,
    threadAnswer: `${THREAD_WORDS.threadAnswer} The tide note is card ${cardId}, the old berth question is card ${endedId}, and card-in-front is no card.`,
    threadCard: cardId,
    threadEnded: endedId,
  };
}

/** A first mate card the captain already answered, so the home keeps it as an ended card. */
function endedCardFor(core: Core) {
  const { supervisor } = core.services;
  const id = supervisor.addFirstmateCard({
    id: "phone-thread-ended",
    title: "The old berth question",
    body: "<p>Berth four stays with the ferry.</p>",
    actions: [{ id: "go", label: "Go", default: true }],
  });
  supervisor.cards.resolve(
    supervisor.cards.get(id) as Parameters<typeof supervisor.cards.resolve>[0],
    "go",
    "go",
  );
  return id;
}

/** The harbour chart's survey, a message a day: with the thread's first lines, longer than an iPad's screen. */
const SURVEY_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"].map((day, index) =>
  [
    `${day} is day ${index + 1} of the survey.`,
    "The boat leaves the inner quay at first light.",
    "It sounds the channel from the outer buoy to the north entrance.",
    "Two divers look at the old wreck while the tide is slack.",
    "Nobody ties up at the quay until the boat is back.",
    "The new depths go on this chart the same evening.",
  ].join("\n"),
);

/** The answer names the captain's reply on the chart's thread; its closing words before it left that reply open. */
export function answerHarbourThread(core: Core, cardID: string, noteCardID: string) {
  const words = threadWordsFor(noteCardID, core);
  const { cards } = core.services.supervisor;
  const harbourReply = cards.thread(cardID).messages.findLast((line) => line.who === "captain")?.id;
  cards.addMessage(
    cardID,
    "firstmate",
    words.threadAnswer,
    undefined,
    undefined,
    undefined,
    false,
    harbourReply !== undefined ? { answersMessage: harbourReply } : {},
  );
  cards.closeOut({ kind: "firstmate" }, "turn-end");
  return { ok: true, ...words };
}

/** Puts the survey on the chart's thread, so a reading of the whole of it has to be followed. */
export function lengthenHarbourThread(core: Core, cardID: string) {
  const { cards } = core.services.supervisor;
  for (const day of SURVEY_DAYS) cards.addMessage(cardID, "firstmate", day);
  cards.closeOut({ kind: "firstmate" }, "turn-end");
  cards.flushBroadcast();
  const { messages } = cards.thread(cardID);
  return { count: messages.length, first: messages[0]?.text, last: SURVEY_DAYS.at(-1) };
}

/** Real saved-round shapes through the task owner, not a replacement reply store or renderer hook. */
export function seedReplyReading(tasks: TaskService, broadcastEvent?: (event: FmEvent) => void) {
  const problemWords = plainProblem(undefined);
  const at = Date.now();
  for (const [index, round] of [
    {
      id: "reading-long",
      text: REPLY_READING_QUESTION,
      reply: { text: REPLY_NOTE_WORDS.replace(/\s+/g, " "), words: REPLY_NOTE_WORDS },
    },
    { id: "reading-picture", text: "", reply: { text: problemWords, problem: true } },
  ].entries()) {
    tasks.capture.openAsk({
      id: round.id,
      at: at + index,
      text: round.text,
      ...(round.text ? {} : { images: [{ mimeType: "image/png" }] }),
    });
    tasks.capture.setAskReply(round.id, round.reply);
    tasks.capture.setAskDelivery(round.id, "covered");
    tasks.capture.closeAsk(round.id, "closed");
    tasks.capture.markAnswered(round.id, null);
  }
  // A turn ends by sending its reply line, which is when a connected phone reads the last turn again. These rounds had
  // no turn, so without the line a phone back from the background replays what it missed and keeps the older round.
  broadcastEvent?.({
    type: "firstmate_reply",
    text: problemWords,
    problem: true,
    askId: "reading-picture",
  });
  return { question: REPLY_READING_QUESTION, words: REPLY_NOTE_WORDS, problemWords };
}

/**
 * INF-6366's cards on the phone's home. Four are answered from the phone so the strip and the Conversation show the
 * act as a card round: `conversation-card`, a first mate card answered with its own button; `conversation-waiting`, one
 * left waiting for the Cards view and then pressed, so two card acts follow a message; `conversation-crew-card`, a
 * crewmate's note to type a line under, which is not a message; and `conversation-mate-card`, a first mate card to
 * type a line under, which is also a message and keeps its reply line. `conversation-names-card` is not answered:
 * it is a first mate card with saved replies that name it by its id and a board task by its key, for the
 * Conversation's links.
 */
export function raiseConversationCard(core: Core, command?: string) {
  const firstmate = (card: Parameters<Core["services"]["supervisor"]["addFirstmateCard"]>[0]) => ({
    id: core.services.supervisor.addFirstmateCard(card),
    title: card.title,
  });
  switch (command) {
    case "conversation-card":
      return {
        ...firstmate({
          id: "phone-conversation-chart",
          title: "Pick the chart style",
          body: "<p>Bars read best for a week of counts; lines read best for a trend.</p>",
          actions: [
            { id: "bars", label: "Use bars", default: true },
            { id: "lines", label: "Use lines" },
          ],
        }),
        label: "Use bars",
      };
    case "conversation-waiting":
      return {
        ...firstmate({
          id: "phone-conversation-waiting",
          title: "Which harbour goes first?",
          body: "<p>Both harbours need a fresh chart this week.</p>",
          actions: [
            { id: "north", label: "North first", default: true },
            { id: "south", label: "South first" },
          ],
        }),
        label: "North first",
      };
    case "conversation-names-card": {
      // The first mate's saved reply names this card by its id and card-in-front, which no card has, so the Conversation
      // sheet links the first only.
      const named = firstmate({
        id: "phone-conversation-mooring",
        title: "The mooring plan",
        body: "<p>Three berths are free on the north quay.</p>",
        actions: [{ id: "ok", label: "Looks right", default: true }],
      });
      // A task on the board whose key an earlier reply writes, which the phone links and opens as its record. Each link is
      // in a reply of its own: XCTest read a link in a reply that holds two with no frame or missed the other altogether,
      // depending on where each sat, so a tap is made on a reply with one link.
      const task = seedTask(core.services.tasks, {
        id: "phone-conversation-linked-task",
        title: "Chart the mooring berths",
        status: "idle",
        shape: { kind: "research", deliverable: "answer" },
      });
      const { capture } = core.services.tasks;
      const answer = (id: string, at: number, question: string, reply: string) => {
        capture.openAsk({ id, at, text: question });
        capture.setAskReply(id, { text: reply });
        capture.setAskDelivery(id, "covered");
        capture.closeAsk(id, "closed");
        capture.markAnswered(id, null);
      };
      answer(
        "reading-names-key",
        Date.now() - 3000,
        "Who charts the berths?",
        `${task.key} charts the berths.`,
      );
      answer(
        "reading-names-card",
        Date.now(),
        "Where is the mooring plan?",
        `It is card ${named.id}, and card-in-front is no card.`,
      );
      return { ...named, taskKey: task.key, taskTitle: task.title };
    }
    case "conversation-mate-card":
      return firstmate({
        id: "phone-conversation-reminder",
        title: "Your reminders",
        body: "<p>The usage check is set for Friday at 9:00 AM.</p>",
        actions: [],
      });
    default: {
      const task = seedTask(core.services.tasks, {
        id: "phone-conversation-crew",
        title: "Chart the harbour soundings",
        status: "idle",
        shape: { kind: "research", deliverable: "answer" },
      });
      const cards = core.services.supervisor.cards;
      const title = "The soundings are charted";
      const id = cards.emitCrewmateCard(
        task.id,
        {
          id: "phone-conversation-soundings",
          title,
          body: "<p>Both channels hold four fathoms at low water.</p>",
          actions: [],
        },
        "crew",
      );
      cards.closeOut({ kind: "crewmate", taskId: task.id }, "idle");
      return { id, title };
    }
  }
}
