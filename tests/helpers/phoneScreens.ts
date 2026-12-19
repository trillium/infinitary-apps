import { bindConnector } from "@core/axi/commandDoor";
import type { Core } from "@core/index";
import { type CardView, type CardViewAsk, viewsAs } from "@shared/screens";
import { seedCardMediaDirectory } from "../e2e/cardFixtures";
import { HARBOUR_LEGS, harbourChart } from "./harbourChart";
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
 * front, sizes, scrolls and opens a picture of it, and presses a button on it. Every reading and move goes through the connector's own tools; `press` and `release` send the same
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
        { name: "abilities", values: ["screens", "read", "answer"], changed: true },
        { name: "grants", values: [], changed: true },
      ]);
      await clearPhoneCards(core);
      return raise(PHONE_SCREENS_FIRST);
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
     * Waits until the program reads the phone viewing its front card as `view` says, `open` a picture's number, a kind
     * or null for nothing open, and answers that view.
     */
    async view(body: string) {
      const { open, ...ask } = JSON.parse(body) as CardViewAsk & { open?: null | number | string };
      const kind = typeof open === "string" ? open : undefined;
      const want: CardViewAsk = {
        ...ask,
        ...(open === undefined || typeof open === "string" ? {} : { picture: open }),
      };
      const until = Date.now() + 20_000;
      let read = (await call("screens", {})) as { revision: number; screens: ScreenRow[] };
      for (;;) {
        const view = read.screens.find((one) => one.kind === "phone")?.view;
        // A card that fits whole is at every place to a program, which is not what a part that scrolled one waits for.
        if (
          view &&
          viewsAs(view, want) &&
          (want.scroll === undefined || view.scroll !== null) &&
          (kind === undefined || view.open?.kind === kind)
        )
          return { view };
        if (Date.now() > until)
          throw new Error(
            `The phone never viewed its card as ${body}: ${JSON.stringify(read.screens)}`,
          );
        read = (await call("screens", { after: read.revision, wait_seconds: 5 })) as typeof read;
      }
    },
    /** The program brings `card` to the phone's front with show_card, and asks how it is viewed when the part does. */
    async show(body: string) {
      const asked = JSON.parse(body) as { card: string } & CardViewAsk;
      return call("show_card", { screen: (await phoneRow()).screen, ...asked });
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
