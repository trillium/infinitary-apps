import { bindConnector } from "@core/axi/commandDoor";
import type { Core } from "@core/index";
import { seedTask } from "@core/tasks/seedTask";
import type { CardView, ScreenMedia } from "@shared/fork_screenView";
import { seedCardMediaDirectory } from "../e2e/cardFixtures";
import { HARBOUR_LEGS, harbourChart } from "./fork_harbourChart";
import { keepHarbourCardFiles } from "./phoneCardFiles";
import { clearPhoneCards } from "./phoneCrewCards";

/** The program the part connects, as a kiosk would through `infinitary-axi mcp`. */
const SERVICE = "harbour-kiosk";

/** The card the phone shows first, and the one a program brings to its front. */
export const PHONE_SCREENS_FIRST = {
  id: "phone-screens-report",
  title: "Publish the harbour survey report",
  body: "<p>The survey report is ready. Publishing it sends the link to the harbour office.</p>",
  actions: [
    { id: "tomorrow", label: "Tomorrow morning" },
    { id: "publish", label: "Publish now", default: true },
  ],
};
export const PHONE_SCREENS_SECOND = {
  id: "phone-screens-crane",
  title: "Book the crane for Thursday",
  body: "<p>The crane company holds Thursday until noon.</p>",
  actions: [
    { id: "later", label: "Ask again later" },
    { id: "book", label: "Book the crane", default: true },
  ],
};

/** The chart's button that puts words in the message box. */
const CHART_DRAFT = {
  label: "Ask for the tide readings",
  words: "Ask the harbour office for the tide readings behind this chart.",
};

type ScreenRow = {
  view?: CardView | null;
  place?: { top: number; bottom: number; at_end: boolean };
  screen: string;
  on: string;
  kind: "window" | "phone";
  visible: boolean;
  card: null | {
    id: string;
    title: string;
    version: string;
    actions: { id: string; label: string }[];
  };
};

/**
 * The screens part's computer side (ios/Infinitary/InfinitaryUITests/PhoneJourney+Screens.swift, docs/screens.md): a
 * program the captain allowed to see the screens, read cards and answer them, connected to the test home's real core
 * through its real connector, reads which card the phone shows in front and how it views it, brings another card to its
 * front, sizes, scrolls and opens a picture of it, and presses a button on it. Every reading and move goes through the connector's own tools, except `run-real`, which sends `inf:window:run` through the core; `press` and `release` send the same
 * frames the connector's press sends, held until the part says, since the connector holds a press for its drawn time
 * alone.
 */
export function phoneScreensControls(core: Core) {
  const connector = core.services.connector;
  // The test home opens no command door, which is where the app binds its connector.
  bindConnector(core);
  let id = 0;
  const rpc = (method: string, params: unknown) =>
    JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params });
  const call = async (name: string, args: unknown): Promise<Record<string, unknown>> => {
    const out = JSON.parse(
      await connector.handle(SERVICE, rpc("tools/call", { name, arguments: args })),
    );
    const text = out.result?.content?.[0]?.text ?? out.error?.message;
    if (out.error || out.result?.isError) throw new Error(`${name} was refused: ${text}`);
    return JSON.parse(text);
  };
  const phoneRow = async (): Promise<ScreenRow> => {
    const read = (await call("screens", {})) as { screens: ScreenRow[] };
    const row = read.screens.find((one) => one.kind === "phone");
    if (!row) throw new Error(`No phone among the screens: ${JSON.stringify(read.screens)}`);
    return row;
  };
  const raise = (card: Parameters<typeof core.services.supervisor.addFirstmateCard>[0]) => {
    // The core names the card itself (`card-fm-` before the id given).
    const cardId = core.services.supervisor.addFirstmateCard(card);
    core.services.supervisor.cards.closeOut({ kind: "firstmate" }, "turn-end");
    core.services.supervisor.cards.flushBroadcast();
    return { cardId, title: card.title };
  };

  const steps = {
    /** Connects the program with its connect card's ticks, clears Home and puts up the first card. */
    async connect() {
      await connector.handle(SERVICE, rpc("tools/list", {}));
      connector.allow(SERVICE, [
        { name: "abilities", values: ["screens", "read", "answer", "commands"], changed: true },
        { name: "grants", values: [], changed: true },
      ]);
      await clearPhoneCards(core);
      return raise(PHONE_SCREENS_FIRST);
    },
    /** A note, which leaves Home by its own Done and has no Decline. The chart is still on Home: a card there stays in front. */
    async note() {
      await clearPhoneCards(core);
      const card = {
        id: "phone-screens-note",
        title: "The tide gauge was read",
        body: "<p>The gauge read 2.1 metres.</p>",
        actions: [],
      };
      const cardId = core.services.supervisor.addFirstmateCard(card);
      core.services.supervisor.cards.flushBroadcast();
      return { cardId, title: card.title };
    },
    /** A task with a card of its own, so its record has tabs, its key for the go-to command, and that card. */
    async task() {
      await clearPhoneCards(core);
      const task = seedTask(core.services.tasks, {
        id: "phone-screens-task",
        title: "Survey the east quay",
        status: "idle",
      });
      const cards = core.services.supervisor.cards;
      const cardId = cards.emitCrewmateCard(
        task.id,
        {
          id: "phone-screens-quay",
          title: "Which quay first?",
          body: "<p>The east quay or the west quay.</p>",
          actions: [
            { id: "east", label: "East quay", default: true },
            { id: "west", label: "West quay" },
          ],
        },
        task.title,
        "Opus 5.5",
        "on Mac mini",
      );
      cards.closeOut({ kind: "crewmate", taskId: task.id }, "idle");
      cards.flushBroadcast();
      return { key: core.services.tasks.get(task.id)?.key, title: task.title, cardId };
    },
    /** Puts up the second card behind the one the phone shows. */
    second() {
      return raise(PHONE_SCREENS_SECOND);
    },
    /**
     * Waits, on the connector's own screens tool, until the phone is listed showing `card` in front (null: none), and
     * answers its row.
     */
    async wait(body: string) {
      const { card } = JSON.parse(body) as { card: string | null };
      const until = Date.now() + 20_000;
      let read = (await call("screens", {})) as { revision: number; screens: ScreenRow[] };
      for (;;) {
        const row = read.screens.find((one) => one.kind === "phone");
        if (row && (row.card?.id ?? null) === card) return { row };
        if (Date.now() > until)
          throw new Error(
            `The phone never showed ${card} in front: ${JSON.stringify(read.screens)}`,
          );
        read = (await call("screens", { after: read.revision, wait_seconds: 5 })) as typeof read;
      }
    },
    /** Puts up the long survey card with its three pictures, a file and a button that drafts a message. */
    chart(_body: string, { userData, task }: { userData: string; task: string }) {
      const chart = harbourChart(seedCardMediaDirectory(userData, task), task);
      return {
        ...raise({
          id: "phone-screens-chart",
          ...chart,
          body: `${chart.body}<p><button type="button" data-inf-draft="${CHART_DRAFT.words}">${CHART_DRAFT.label}</button></p>`,
          files: keepHarbourCardFiles(core.paths, task).slice(0, 1),
        }),
        pictures: HARBOUR_LEGS.length,
        draft: CHART_DRAFT,
      };
    },
    /**
     * Waits until the program reads the phone viewing its front card as the part says - `open` a picture's number, a kind
     * or null for nothing open, `top` how far down - and answers that view and place.
     */
    async view(body: string) {
      const want = JSON.parse(body) as {
        maximized?: boolean;
        top?: number;
        open?: null | number | ScreenMedia;
      };
      const until = Date.now() + 20_000;
      let read = (await call("screens", {})) as { revision: number; screens: ScreenRow[] };
      for (;;) {
        const row = read.screens.find((one) => one.kind === "phone");
        const open = row?.view?.open;
        if (
          row?.view &&
          row.place &&
          (want.maximized === undefined || row.view.maximized === want.maximized) &&
          (want.top === undefined || row.place.top === want.top) &&
          (want.open === undefined ||
            (want.open === null ? open === null : [open?.number, open?.kind].includes(want.open)))
        )
          return { view: row.view, place: row.place };
        if (Date.now() > until)
          throw new Error(
            `The phone never viewed its card as ${body}: ${JSON.stringify(read.screens)}`,
          );
        read = (await call("screens", { after: read.revision, wait_seconds: 5 })) as typeof read;
      }
    },
    /** The program shows `card` sized, scrolled or with a picture open, as the part asks; a refusal comes back in its words. */
    async guide(body: string) {
      const { screen } = await phoneRow();
      return call("show", { screen, ...JSON.parse(body) }).catch((error: Error) => ({
        result: error.message,
      }));
    },
    /** The program scrolls the card in front to the point the part names. */
    async scroll(body: string) {
      const { screen } = await phoneRow();
      return call("scroll", { screen, ...JSON.parse(body) });
    },
    /** The program brings `card` to the phone's front with show_card. */
    async show(body: string) {
      const { card } = JSON.parse(body) as { card: string };
      return call("show_card", { screen: (await phoneRow()).screen, card });
    },
    /** The program runs a window command on the iPhone, as the first mate hands it to the phone's own screens. */
    async run(body: string) {
      const { command, target } = JSON.parse(body) as { command: string; target?: string };
      return call("window_run", { command, screen: "iphone", ...(target ? { target } : {}) });
    },
    /**
     * The first mate's own run, sent through the core's `inf:window:run` and not the connector's tool, which asks the
     * phone a dry question and presses in the core: this one reaches the phone's own press.
     */
    async "run-real"(body: string) {
      const { command, target } = JSON.parse(body) as { command: string; target?: string };
      const answer = await core.dispatch("inf:window:run", [
        command,
        false,
        "iphone",
        target,
        false,
      ]);
      return { ran: answer.ran ? "yes" : "no", message: answer.message };
    },
    /** The frame the connector's press sends before it presses `button` on `card`, held until `release`. */
    press(body: string) {
      const { card, button } = JSON.parse(body) as { card: string; button: string };
      return { drawn: core.services.screens.press(card, button) };
    },
    /** The frame the connector sends when its press ends without the card leaving, as a refused press does. */
    release(body: string) {
      const { card, button } = JSON.parse(body) as { card: string; button: string };
      core.services.screens.release(card, button);
      return { released: button };
    },
    /** The program presses `button` on the card the phone shows, at the version the screens tool read. */
    async choose(body: string) {
      const { button } = JSON.parse(body) as { button: string };
      const row = await phoneRow();
      if (!row.card) throw new Error("The phone shows no card to press");
      return call("choose", { card: row.card.id, version: row.card.version, button });
    },
  };

  return {
    /** Answers the part's `POST screens-<step>` requests; any other answers undefined, its body left unread. */
    async command(
      key: string,
      body: () => Promise<string>,
      /** The test home's folder and its task, which name a card picture's address. */
      userData: string,
      task: string,
    ): Promise<unknown> {
      const name = key.replace(/^POST screens-/, "");
      if (name === key || !Object.hasOwn(steps, name)) return undefined;
      return steps[name as keyof typeof steps](await body(), { userData, task });
    },
  };
}
