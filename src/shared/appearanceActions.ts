import { z } from "zod";
import type { ActionLine } from "./actions";
import { cardMiniMapLines } from "./fork_cardMiniMapActions";
import { magazineLines } from "./fork_magazineActions";
import { hatsLines } from "./hatsActions";
import * as m from "./i18n/messages.generated";
import { said, saidPart } from "./i18n/said";
import { choosableLanguages } from "./i18n/start";
import type { KeyReminders } from "./keyReminders";
import { lineEnderLines } from "./lineEnders";
import {
  type Appearance,
  type CrewLabels,
  cardViewSchema,
  crewGroupingSchema,
  crewLabelsOf,
  crewLabelsSchema,
  DEFAULT_CREW_LABELS,
  defaultCardSizeSchema,
  uiSizeSchema,
  washStrengthSchema,
} from "./preferences";
import {
  buildContentsValue,
  cardBackValue,
  cardsRoomValue,
  cardViewValue,
  chatBesideValue,
  choiceLeavesAtOnceValue,
  computerLinksValue,
  crewFinishesDeclaredValue,
  crewGroupingValue,
  crewLabelsValue,
  crewModelNamesValue,
  fastPathPressesValue,
  newOpensCardsValue,
  readCardsAloudValue,
  replyKeyCrewmateValue,
  screenStepsValue,
  sendOpensConversationValue,
  sideBySideValue,
  sizeValue,
  taskKeyNamesValue,
  tradeoffChartValue,
  washValue,
  zenOfferedValue,
  zenValue,
} from "./settingValues";
import { tradeoffChartSchema } from "./tradeoffChartStyle";
import { DEFAULT_USAGE_UNIT, usageUnitSchema } from "./usage";
import { viewFollowLines } from "./viewFollowActions";

/** What a crew labels change's Activity line says each choice shows. */
// i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
const CREW_LABEL_DONE: Record<CrewLabels, string> = {
  model: "show model names",
  key: "show task keys",
  short: "show short titles",
  off: "off",
};

/**
 * Settings → Appearance's lines past the theme and fonts, and Usage's unit:
 * each changes its own fields of the one appearance request
 * (primitives/app-actions.md).
 */
export const appearanceLines = {
  ...hatsLines,
  ...lineEnderLines,
  ...viewFollowLines,
  ...magazineLines,
  ...cardMiniMapLines,
  "window-wash": {
    fields: ["washStrength"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ strength: washStrengthSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Window wash opacity, 0–100 percent, when asked.",
    toRequest: (v, current) => [{ ...(current as Appearance), washStrength: v.strength }],
    readValue: washValue,
    done: (v) => `window wash ${v.strength}%`,
    settled: (from, to) => `window wash ${from.strength}% → ${to.strength}%`,
  },
  "window-size": {
    fields: ["size"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ size: uiSizeSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Whole-window size, 80, 90, 100, 110, 125 or 150 percent, when asked: larger makes text and everything around it bigger, and smaller fits more on a small screen. The size keys and the View menu step through the same sizes.",
    toRequest: (v, current) => [{ ...(current as Appearance), size: v.size }],
    readValue: sizeValue,
    done: (v) => `window size ${v.size}%`,
    settled: (from, to) => `window size ${from.size}% → ${to.size}%`,
  },
  "crew-labels": {
    fields: ["crewLabels", "showCrewModelNames"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ label: crewLabelsSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "What each crewmate's label in the crew animation shows, when asked: short (the default) its task's short title, model names its model, key its task's key, and off shows none. Labels show only while one orbit holds the crew, 12 or fewer.",
    toRequest: (v, current) => [
      {
        ...(current as Appearance),
        crewLabels: v.label,
        showCrewModelNames: v.label !== "off",
      },
    ],
    readValue: crewLabelsValue,
    done: (v) => `crew labels ${CREW_LABEL_DONE[v.label as CrewLabels]}`,
  },
  // A panel's older switch (src/shared/panelSettings.ts): visible false is
  // Off, and visible true shows the default only when the labels were off,
  // so it never undoes a model or key someone chose.
  "crew-model-names": {
    fields: ["crewLabels", "showCrewModelNames"],
    saidBy: "crew-labels",
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ visible: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Show or hide the crew labels, kept for panels; use crew-labels to choose what they show.",
    toRequest: (v, current) => {
      const was = crewLabelsOf(current as Appearance);
      const label: CrewLabels = !v.visible ? "off" : was === "off" ? DEFAULT_CREW_LABELS : was;
      return [{ ...(current as Appearance), crewLabels: label, showCrewModelNames: v.visible }];
    },
    readValue: crewModelNamesValue,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => `crew labels ${v.visible ? "shown" : "hidden"}`,
  },
  "card-view": {
    fields: ["cardView"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ view: cardViewSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Whether the main screen shows the cards waiting on the captain as a stack, one card at a time (the default), or as a list of one-line rows like an inbox, when asked; the same as the switch left of the pager and ⇧⌘U. In one view, switching shows the chosen view at once and closes the conversation. With fewer than 2 entries the list shows the lone card open. Side by side, the list already stands beside the card unless the conversation occupies its place in two columns. Switching to List then restores that column. Otherwise the choice shows once one view stands. Turn side-by-side-views off only if asked. The card overlay over games always shows the stack. Each computer keeps its own view; use computer for the window the captain is using or names. It changes only how that window shows the cards, never any card.",
    toRequest: (v, current) => [{ ...(current as Appearance), cardView: v.view }],
    readValue: cardViewValue,
    done: (v) =>
      v.view === "list" ? m.settingsAppearanceCardsList() : m.settingsAppearanceCardsStack(),
    doneSaid: (v, { who, computer }) =>
      computer
        ? said("feedCardView", {
            who,
            computer,
            view:
              v.view === "list"
                ? saidPart("settingsAppearanceCardsList")
                : saidPart("settingsAppearanceCardsStack"),
          })
        : undefined,
  },
  "side-by-side-views": {
    fields: ["sideBySideViews"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Show views side by side on wide windows, when asked: on (the default) shows the card list, the card and the conversation as columns once the window is wide enough; off keeps one view at a time. It changes only how this window lays them out, never any card.",
    toRequest: (v, current) => [{ ...(current as Appearance), sideBySideViews: v.on }],
    readValue: sideBySideValue,
    done: (v) => `side-by-side views ${v.on ? "on" : "off"}`,
  },
  "cards-room": {
    fields: ["cardsRoom"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Give a maximized card more room, when asked: on (the default) lets the top bar, the card's top row, its fact strip and the page arrows step aside as the person scrolls down a maximized card, and bring them back as they scroll up; off keeps them in sight. It changes only how this window lays the card out, never any card.",
    toRequest: (v, current) => [{ ...(current as Appearance), cardsRoom: v.on }],
    readValue: cardsRoomValue,
    // i18n-exempt: a catalog action's Activity line without doneSaid stays English (docs/i18n.md, "Saved facts")
    done: (v) => `more room for cards ${v.on ? "on" : "off"}`,
  },
  "chat-beside": {
    fields: ["chatBesideWideCards"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Chat beside wide cards, when asked: on (the default) opens a maximized card's thread column beside it before any message, with the reply field and the card's choices in it, while the card keeps at least 800 px beside the thread; off keeps the reply field under the card until the thread has a message or the captain opens it. It changes only where the field sits in this window, never any card.",
    toRequest: (v, current) => [{ ...(current as Appearance), chatBesideWideCards: v.on }],
    readValue: chatBesideValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `chat ${v.on ? "opens beside wide cards" : "stays under the card"}`,
  },
  "new-opens-cards": {
    fields: ["newOpensCards"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: 'Open new cards from the new count, when asked: on (the default) makes "N new" beside the count of cards, under the conversation and the resting card list, a button that opens the first new card and then the next; off leaves it a plain count there. It changes only that press in this window, never any card.',
    toRequest: (v, current) => [{ ...(current as Appearance), newOpensCards: v.on }],
    readValue: newOpensCardsValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `new count ${v.on ? "opens new cards" : "only counts"}`,
  },
  "choice-leaves-at-once": {
    fields: ["choiceLeavesAtOnce"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Move to the next card as soon as you choose, when asked: on (the default) takes a card away the moment a choice on it is pressed, so the next card comes up while the choice is sent, and brings it back with the reason if the choice fails; off keeps the card up, reading Working..., until the choice is answered. It changes only how this window shows a press, never what a choice does.",
    toRequest: (v, current) => [{ ...(current as Appearance), choiceLeavesAtOnce: v.on }],
    readValue: choiceLeavesAtOnceValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `choices ${v.on ? "move to the next card at once" : "wait on their card"}`,
  },
  "card-back": {
    fields: ["cardBack"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Go back to the last card you used, when asked: on (the default) lets the window command cards.back, its key and the spoken words card back show the last card the captain pressed, replied on or opened in this window, one card earlier each time; off refuses that command. It changes only how this window moves between cards, never any card's answer.",
    toRequest: (v, current) => [{ ...(current as Appearance), cardBack: v.on }],
    readValue: cardBackValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `going back to the last card used ${v.on ? "on" : "off"}`,
  },
  "crew-finishes-declared": {
    fields: ["crewFinishesDeclared"],
    area: "general",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Let the app finish what a crewmate declared, when asked: on (the default) shows a crewmate's own show_merge_card card itself when the checks it stopped on pass at the same version, story and words, and starts the independent review a Careful builder's report declared ready, so you are woken only for what else the report names; off wakes you and the crewmate as before, with no card shown and no review started by the app.",
    toRequest: (v, current) => [{ ...(current as Appearance), crewFinishesDeclared: v.on }],
    readValue: crewFinishesDeclaredValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `the app ${v.on ? "finishes" : "leaves"} what a crewmate declared`,
  },
  "screen-steps": {
    fields: ["screenSteps"],
    area: "general",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Show the screen step tag and the Screen steps command, when asked: on (the default) draws a card's screen step in its head and pages through the marked cards from the Screen steps command; off draws no tag and refuses the command, and the connector's reads still carry the mark.",
    toRequest: (v, current) => [{ ...(current as Appearance), screenSteps: v.on }],
    readValue: screenStepsValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `screen steps ${v.on ? "shown" : "hidden"}`,
  },
  "read-cards-aloud": {
    fields: ["readCardsAloud"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Read cards aloud, when asked: on (the default) puts a Read aloud button on each card in this window, which reads the card in this computer's own voice with Pause, Stop, line steps and speed; off removes the button and stops any reading. It changes only this window, never a card or another device.",
    toRequest: (v, current) => [{ ...(current as Appearance), readCardsAloud: v.on }],
    readValue: readCardsAloudValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `cards ${v.on ? "offer Read aloud" : "are not read aloud"}`,
  },
  "build-contents": {
    fields: ["buildContents"],
    area: "general",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "The list of what this build adds, when asked: on (the default) lists under Version in Settings, General each change the installed build adds to Infinitary's own version, with the day it landed; off hides the list and keeps the switch. A build that carries no list shows neither.",
    toRequest: (v, current) => [{ ...(current as Appearance), buildContents: v.on }],
    readValue: buildContentsValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `what's in this build ${v.on ? "listed" : "hidden"} in Settings`,
  },
  "send-opens-conversation": {
    fields: ["sendOpensConversation"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Open the conversation when a message is sent, when asked: on (the default) opens the conversation in this window when a message is sent from its main message box, and brings a card the reply shows in front of it; off shows only the last two rounds above the message box. It changes only what this window shows, never any message or card.",
    toRequest: (v, current) => [{ ...(current as Appearance), sendOpensConversation: v.on }],
    readValue: sendOpensConversationValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `sending ${v.on ? "opens the conversation" : "leaves the conversation closed"}`,
  },
  "fast-path-presses": {
    fields: ["fastPathPresses"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Fast path presses, when asked: on (the default) draws a Fast path press on a task's record, its Tasks row and its board tile, which puts the task's waiting heavy runs first in each computer's line; off hides those presses and keeps the first mate's priority 0 and every task's priority as they are.",
    toRequest: (v, current) => [{ ...(current as Appearance), fastPathPresses: v.on }],
    readValue: fastPathPressesValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `the Fast path presses ${v.on ? "drawn" : "hidden"}`,
  },
  "reply-key-crewmate": {
    fields: ["replyKeyCrewmate"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Reply keys reach the Crewmate box (Settings, Keyboard), when asked: on (the default) makes Go to the card's reply, and Go to the card's reply and clear it, on a task's own card whose crewmate has started and is still open, show its Crewmate tab and put the caret in the box that tells the crewmate something; off leaves those keys refused there, as before. It changes only where this window's keys put focus.",
    toRequest: (v, current) => [{ ...(current as Appearance), replyKeyCrewmate: v.on }],
    readValue: replyKeyCrewmateValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `reply keys ${v.on ? "reach" : "leave"} the Crewmate box`,
  },
  "computer-links": {
    fields: ["computerLinks"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Link the person's computers' addresses in cards, when asked: on (the default) makes one of the person's computers written in a card or its thread by its short name and a port, such as macbook:8300, a link that opens that computer's page over plain http in their browser; off leaves those words plain and opens none of them. Addresses with https:// and this computer's own addresses link either way. It changes only how cards are drawn and opened, never a card's words.",
    toRequest: (v, current) => [{ ...(current as Appearance), computerLinks: v.on }],
    readValue: computerLinksValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `computer addresses in cards ${v.on ? "linked" : "left as words"}`,
  },
  "zen-mode-offered": {
    fields: ["zenOffered", "zen"],
    sets: (v) => (v.on ? ["zenOffered"] : ["zenOffered", "zen"]),
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Offer Zen mode, when asked: on (the default) offers Zen mode's top bar button, its key, its View menu item and its words in command search; off removes the button, key and words, greys out the View menu item, and leaves Zen mode if this computer's window was in it. It changes only what this computer's window offers, never any card.",
    toRequest: (v, current) => [
      {
        ...(current as Appearance),
        zenOffered: v.on,
        // A window left in Zen when the switch goes off would have no way back, so it leaves.
        ...(v.on ? {} : { zen: false }),
      },
    ],
    readValue: zenOfferedValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `Zen mode ${v.on ? "offered" : "not offered"}`,
  },
  "zen-mode": {
    fields: ["zen"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Zen mode, when asked, \"zen mode\": on takes this computer's window to the whole screen, hides the top bar until the pointer rests on the top edge and folds the side panels; off brings the usual window back. It works only while Zen mode is offered (the zen-mode-offered line). Its key, the View menu and command search turn it too. It changes only how this computer's window looks, never any card.",
    toRequest: (v, current) => {
      if (v.on && (current as Appearance).zenOffered === false)
        throw new Error(
          "Zen mode is not offered, so this window cannot enter it. Turn the zen-mode-offered line on first, if the captain asked for that.",
        );
      return [{ ...(current as Appearance), zen: v.on }];
    },
    readValue: zenValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `Zen mode ${v.on ? "on" : "off"}`,
  },
  "task-key-names": {
    fields: ["taskKeyNames"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ on: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "How this window writes task keys, when asked: off (the default) writes the short code, LIGH-4; on writes the project's name, lighthouse-4, in lowercase with hyphens for spaces. It changes only how keys are drawn: write and read keys as before, the short code or the name with its number both name the task, and nothing stored changes.",
    toRequest: (v, current) => [{ ...(current as Appearance), taskKeyNames: v.on }],
    readValue: taskKeyNamesValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `task keys ${v.on ? "as project names" : "as short codes"}`,
  },
  "tradeoff-chart": {
    fields: ["tradeoffChart"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ chart: tradeoffChartSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "How this window draws a card's tradeoff tables, when asked: bars (the default) draws each option once, with a bar of three steps for each heading; radar draws two headings as a plane and three or more as a small radar for each option. It changes only how this window draws the chart: write tradeoff tables as before, and a phone or a shared page draws bars.",
    toRequest: (v, current) => [{ ...(current as Appearance), tradeoffChart: v.chart }],
    readValue: tradeoffChartValue,
    // i18n-exempt: served to the first mate, a model, never shown
    done: (v) => `tradeoff charts drawn as ${v.chart === "radar" ? "the radar" : "bars"}`,
  },
  "crew-grouping": {
    fields: ["crewGrouping"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    // An older phone's switch saves through this action's own write.
    channels: ["inf:settings:crew-grouping:set"],
    value: z.strictObject({ grouping: crewGroupingSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "How the crew animation groups the crew, when asked: computer (the default) seats each computer's crew together; project seats each project's crew together, whichever computer runs them; none seats every crewmate on the first mate's ring. It changes only where crew sit in this computer's animation, never the choice another computer or a phone keeps for itself, tasks, focus or where work runs.",
    toRequest: (v, current) => [{ ...(current as Appearance), crewGrouping: v.grouping }],
    readValue: crewGroupingValue,
    done: (v) =>
      v.grouping === "project"
        ? m.settingsAppearanceCrewGroupedByProject()
        : v.grouping === "none"
          ? m.settingsAppearanceCrewNotGrouped()
          : m.settingsAppearanceCrewGroupedByComputer(),
  },
  "ambient-away": {
    fields: ["ambientPlaysWhenAway"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ pause: z.boolean() }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Pause when you're away, when asked: with pause true the ambient music pauses while nobody is at the computer and plays again once someone is back (the default); pause false keeps it playing. Only a Mac or a Windows PC notices nobody is there: on Linux the music never pauses for this, whatever the switch says, so never tell a Linux user it does.",
    toRequest: (v, current) => [{ ...(current as Appearance), ambientPlaysWhenAway: !v.pause }],
    readValue: (current) => ({ pause: (current as Appearance).ambientPlaysWhenAway !== true }),
    done: (v) => `ambient music ${v.pause ? "pauses" : "plays"} while you're away`,
  },
  "card-size": {
    // Keep cards maximized turned on or off forgets the last maximize (cardsMaximized).
    fields: ["defaultCardSize", "keepCardsMaximized", "cardsMaximized"],
    sets: (v) => [
      ...(v.size === undefined ? [] : ["defaultCardSize"]),
      ...(v.keepMaximized === undefined ? [] : ["keepCardsMaximized", "cardsMaximized"]),
    ],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z
      .strictObject({
        size: defaultCardSizeSchema.optional(),
        keepMaximized: z.boolean().optional(),
      })
      .refine((v) => v.size !== undefined || v.keepMaximized !== undefined, {
        // i18n-exempt: served to the first mate, a model, never shown
        message: "Name size, keepMaximized or both.",
      }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "The size a card opens at (usual, wide, full or maximized) and Keep cards maximized, when asked: with it on, every card shows maximized after one is maximized, until one is restored.",
    // As the Settings switch: turning Keep cards maximized on or off forgets the last maximize.
    toRequest: (v, current) => [
      {
        ...(current as Appearance),
        ...(v.size === undefined ? {} : { defaultCardSize: v.size }),
        ...(v.keepMaximized === undefined
          ? {}
          : { keepCardsMaximized: v.keepMaximized, cardsMaximized: false }),
      },
    ],
    readValue: (current) => ({
      size: (current as Appearance).defaultCardSize ?? "usual",
      keepMaximized: (current as Appearance).keepCardsMaximized ?? false,
    }),
    done: (v) => `cards open ${v.size}, keep maximized ${v.keepMaximized ? "on" : "off"}`,
  },
  language: {
    fields: ["language"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({
      language: z
        .string()
        .refine((tag) => choosableLanguages().includes(tag), {
          // i18n-exempt: served to the first mate, a model, never shown
          message: `Choose one of ${choosableLanguages().join(", ")}, or null for the default.`,
        })
        .nullable(),
    }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: `The language the app speaks, when asked: one of ${choosableLanguages().join(", ")} by its tag, or null for the default.`,
    // No language is the default: the core removes the saved choice.
    toRequest: (v, current) => {
      const { language: _was, ...rest } = current as Appearance;
      return [v.language === null ? rest : { ...rest, language: v.language }];
    },
    readValue: (current) => ({ language: (current as Appearance).language ?? null }),
    done: (v) => `language ${v.language ?? "default"}`,
  },
  "usage-unit": {
    fields: ["usageUnit"],
    area: "appearance",
    tier: "asked",
    change: "inf:settings:appearance:set",
    current: "inf:settings:appearance:get",
    value: z.strictObject({ unit: usageUnitSchema }),
    // i18n-exempt: served to the first mate, a model, never shown
    line: "Whether Settings → Usage shows amounts in tokens or estimated dollars (usd), when asked.",
    toRequest: (v, current) => [{ ...(current as Appearance), usageUnit: v.unit }],
    readValue: (current) => ({ unit: (current as Appearance).usageUnit ?? DEFAULT_USAGE_UNIT }),
    done: (v) => `usage shown in ${v.unit}`,
  },
  "key-reminders": {
    area: "appearance",
    tier: "asked",
    change: "inf:keyboard:reminders:set",
    current: "inf:keyboard:reminders",
    value: z.union([
      z.strictObject({ on: z.boolean() }),
      z.strictObject({ typingMark: z.boolean() }),
    ]),
    // i18n-exempt: served to the first mate, never shown as UI copy
    line: "Turn the key reminder on or off, as Settings → Keyboard's switch, when asked: after a click on a control that has a key, it names the key for a few seconds. Use typingMark instead of on to set Show key hint when input is out of focus. Each computer's window keeps its own; computer names which, this one's when omitted.",
    toRequest: (v) => [typeof v.typingMark === "boolean" ? { typingMark: v.typingMark } : v.on],
    readValue: (current) => ({
      on: (current as KeyReminders | null)?.on ?? null,
      typingMark: current == null ? null : ((current as KeyReminders).typingMark ?? false),
    }),
    trailOf: (args, result, before) => {
      const field = typeof args[0] === "boolean" ? "on" : "typingMark";
      const value = (result as KeyReminders)[field] ?? false;
      return ((before as KeyReminders | null)?.[field] ?? false) === value
        ? null
        : { [field]: value };
    },
    done: (v) =>
      typeof v.typingMark === "boolean"
        ? v.typingMark
          ? m.settingsKeyboardTypingMarkEnabled()
          : m.settingsKeyboardTypingMarkDisabled()
        : `key reminders ${v.on ? "on" : "off"}`,
  },
} as const satisfies Record<string, ActionLine>;
