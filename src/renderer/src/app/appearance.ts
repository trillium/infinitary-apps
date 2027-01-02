import type { SavedOwnStyle } from "@shared/ambientOwn";
import { themeOf } from "@shared/colorThemes";
import type { FontChoices, FontSlot } from "@shared/fonts";
import type { SavedOwnTheme } from "@shared/ownColorThemes";
import type { OwnListRemoval } from "@shared/ownList";
import {
  type Appearance,
  type CardView,
  type CrewGrouping,
  type CrewLabels,
  crewLabelsOf,
  DEFAULT_AMBIENT_STYLE,
  DEFAULT_AMBIENT_VOLUME,
  DEFAULT_APPEARANCE,
  DEFAULT_CREW_LABELS,
  type DefaultCardSize,
  type Theme,
  type UiSize,
} from "@shared/preferences";
import { DEFAULT_TRADEOFF_CHART, type TradeoffChart } from "@shared/tradeoffChartStyle";
import { DEFAULT_USAGE_UNIT, type UsageUnit } from "@shared/usage";
import type { UsageWrappedSaved } from "@shared/wrappedPicture";
import { isCardOverlayPage } from "../overlay/overlayPage";
import { SettingSave } from "../settings/settingSave";
import { isWebViewPage } from "../webView/webViewPage";
import { forgetConversationVisit } from "./conversationVisit";
import { screenStepsMode } from "./fork_screenSteps";
import { setPageFullScreen } from "./pageFullScreen";
import { LIST_LEAST, sideBySide, stackOf } from "./stack";
import { moveTo } from "./stackActions";
import { columnChange } from "./stage/viewColumns";
import type { ShellGet, ShellSet, ShellState } from "./store";
import { paintWash } from "./windowSolid";

/** One appearance choice, named as the control that writes it. */
export type AppearanceChoice = keyof Appearance;

/**
 * The window's look. The theme and the rest are a persisted PREFERENCE, not
 * window state: the core defines and holds them (src/shared/preferences.ts),
 * and they are only mirrored here so the tree can read them synchronously.
 */
export type AppearanceSlice = {
  /** Dark or Light; with a color theme chosen, that theme's base. */
  theme: Theme;
  /**
   * The color theme over the base, as saved, or null for plain Dark or Light
   * (docs/themes.md). A name this build lacks stays saved and shows the base.
   */
  colorTheme: string | null;
  /** Picks a built-in or own color theme with its base; Dark and Light go through `setTheme`. */
  setColorTheme: (id: string) => void;
  /** The person's own color themes, which the first mate makes (docs/themes.md, "Your own themes"). */
  ownColorThemes: SavedOwnTheme[];
  /** Removes one of the person's own themes; a window wearing it keeps its base. */
  removeOwnColorTheme: (id: string) => void;
  defaultCardSize: DefaultCardSize;
  setDefaultCardSize: (size: DefaultCardSize) => void;
  /** Keep cards maximized: a maximize or restore carries to every card (docs/renderer.md). */
  keepCardsMaximized: boolean;
  setKeepCardsMaximized: (on: boolean) => void;
  /** Whether the last maximize or restore, while Keep cards maximized is on, maximized a card. */
  cardsMaximized: boolean;
  setCardsMaximized: (maximized: boolean) => void;
  size: UiSize;
  setSize: (size: UiSize) => void;
  washStrength: number;
  /** What each crewmate's label shows (docs/crew-orbits.md, "Crew labels"). */
  crewLabels: CrewLabels;
  /** How the crew animation groups the crew (docs/crew-orbits.md, "Grouping the crew"). */
  crewGrouping: CrewGrouping;
  /** Whether the main stage shows the stack or the list of its cards (docs/renderer.md, "The list view"). */
  cardView: CardView;
  /** Whether a wide window shows the views side by side as columns (docs/renderer.md, "Side-by-side views"). */
  sideBySideViews: boolean;
  /** Whether a maximized card gives its bars' room to the words (docs/renderer.md, "More room for cards"). */
  cardsRoom: boolean;
  /**
   * Whether "N new" beside the count of cards, under the conversation and the
   * resting list, opens the first new card and then the next (docs/renderer.md,
   * "The center views").
   */
  newOpensCards: boolean;
  /** Whether a maximized card opens its thread column beside it before any message (Chat beside wide cards). */
  chatBesideWideCards: boolean;
  /**
   * Whether a choice pressed on a card leaves at once, the next card coming
   * up while it is sent (docs/card-threads.md, "A choice leaves at once").
   */
  choiceLeavesAtOnce: boolean;
  /** Whether Go back to the last card you used works (docs/keyboard.md, "Going back to a card"). */
  cardBack: boolean;
  /**
   * Whether a card offers Read aloud, read in this computer's own voice
   * (docs/card-authoring.md, "Reading a card aloud").
   */
  readCardsAloud: boolean;
  /** Whether Settings lists what this build adds (docs/alpha.md, "Fork versions"). */
  buildContents: boolean;
  /** Whether the app finishes what a crewmate declared (docs/delivery-rigor.md). */
  crewFinishesDeclared: boolean;
  /** Whether the window shows the screen step tag and offers the Screen steps command (docs/keyboard.md). */
  screenSteps: boolean;
  /**
   * Whether a message sent from the main message box opens the conversation
   * (docs/composer.md, "The conversation").
   */
  sendOpensConversation: boolean;
  fastPathPresses: boolean;
  /**
   * Whether the window spaces its lines apart while Cursorless hats show
   * (docs/hats.md, "Line height for hats").
   */
  hatsLineHeight: boolean;
  /**
   * Whether Show or hide hats and Turn line height for hats on or off turn
   * Cursorless on while it is off (docs/hats.md, "Hats commands turn Cursorless on").
   */
  hatsCommandsTurnOn: boolean;
  /**
   * Whether a Cursorless take or point on a card body's words starts that body's
   * visual mode or cursor (docs/hats.md, "Cursorless on the card cursor").
   */
  cursorlessCardCursor: boolean;
  /**
   * Whether the window's title names the view and tab the keyboard is in
   * (docs/view-follow.md, "The window title").
   */
  windowTitleNamesView: boolean;
  /**
   * Whether Next tab and Previous tab step the tabs of the area the keyboard
   * is in (docs/view-follow.md, "Next tab and Previous tab").
   */
  nextTabFollowsView: boolean;
  /**
   * Whether one of the person's computers written by its short name and a
   * port in a card's words is a link (docs/card-authoring.md, "Style").
   */
  computerLinks: boolean;
  /** Whether Zen mode is offered at all (docs/renderer.md, "Zen mode"). */
  zenOffered: boolean;
  /**
   * Whether this window is in Zen mode: what the core keeps for this
   * computer's window, or, in a browser's page, only what the page itself is
   * in, since a page never moves the computer's own window.
   */
  zen: boolean;
  /** Whether a maximized card that reads as prose lays out in two columns (docs/renderer.md, "Two columns on maximized cards"). */
  magazineColumns: boolean;
  /** Whether a wide card draws its mini-map at its body's right (docs/renderer.md, "The card mini-map"). */
  cardMiniMap: boolean;
  /** Whether a card at the Wide size grows by the mini-map's room while the map is on (docs/renderer.md, "The card mini-map"). */
  cardMiniMapWidens: boolean;
  /** Whether a task key is drawn with its project's name, `lighthouse-4`. */
  taskKeyNames: boolean;
  /** How this window draws a card's tradeoff tables (docs/card-authoring.md, "The tradeoff chart"). */
  tradeoffChart: TradeoffChart;
  /**
   * Whether the window draws emails, network addresses and keys in the open,
   * rather than hidden until pressed (docs/private-details.md).
   */
  privateDetailsShown: boolean;
  /**
   * Whether the ambient music plays, and how loud, 0-100 (docs/ambient-music.md):
   * one on/off for the sound button, its key and Settings' switch.
   */
  ambientMusic: boolean;
  ambientPlaysWhenAway: boolean;
  ambientVolume: number;
  /**
   * The style it plays, as saved: a name this build lacks stays saved and
   * plays the default (`ambientStyleOf`).
   */
  ambientStyle: string;
  /** The person's own styles, which the first mate writes (docs/ambient-music.md, "Your own styles"). */
  ambientOwnStyles: SavedOwnStyle[];
  /** How Settings → Usage shows every amount, remembered by the core (docs/usage.md). */
  usageUnit: UsageUnit;
  /** The Wrapped view's last options as saved, or null before any (docs/usage.md, "Wrapped"). */
  usageWrapped: UsageWrappedSaved | null;
  /** The local day Wrapped last opened, or null before any (docs/usage.md, "The December door"). */
  usageWrappedOpened: string | null;
  /**
   * The language the captain chose in Settings → Appearance, or null to
   * follow the computer (docs/i18n.md, "The language choice").
   */
  language: string | null;
  setLanguage: (language: string | null) => void;
  /**
   * The fonts the captain chose for the app, reading and code; a slot left
   * out is Infinitary's own (docs/fonts.md).
   */
  fonts: FontChoices;
  /** Chooses one slot's font, or Infinitary's own for null. */
  setFont: (slot: FontSlot, family: string | null) => void;
  /**
   * Why the last appearance write was refused, beside the control that made
   * it, while the window shows the saved look again. The next write clears it.
   */
  appearanceError: { choice: AppearanceChoice; message: string } | null;
  /** The core's saved look, pushed or read: the one way it reaches the window. */
  applyAppearance: (appearance: Appearance) => void;
  /**
   * The phone layout has no list: its pager opens the titles
   * (docs/browser-door.md, "On a phone's screen"). While on, the stage takes
   * the stack and the saved view stays as it is.
   */
  setStackOnly: (on: boolean) => void;
  /** Reads the saved look again, as each Settings view that shows it opens. */
  refreshAppearance: () => void;
  setTheme: (theme: Theme) => void;
  setWashStrength: (strength: number) => void;
  setCrewLabels: (labels: CrewLabels) => void;
  setCrewGrouping: (grouping: CrewGrouping) => void;
  setCardView: (view: CardView) => void;
  setSideBySideViews: (on: boolean) => void;
  setCardsRoom: (on: boolean) => void;
  setNewOpensCards: (on: boolean) => void;
  setChatBesideWideCards: (on: boolean) => void;
  setChoiceLeavesAtOnce: (on: boolean) => void;
  setCardBack: (on: boolean) => void;
  setCrewFinishesDeclared: (on: boolean) => void;
  setScreenSteps: (on: boolean) => void;
  setReadCardsAloud: (on: boolean) => void;
  setBuildContents: (on: boolean) => void;
  setSendOpensConversation: (on: boolean) => void;
  setFastPathPresses: (on: boolean) => void;
  setHatsLineHeight: (on: boolean) => void;
  setHatsCommandsTurnOn: (on: boolean) => void;
  setCursorlessCardCursor: (on: boolean) => void;
  setWindowTitleNamesView: (on: boolean) => void;
  setNextTabFollowsView: (on: boolean) => void;
  setComputerLinks: (on: boolean) => void;
  setZenOffered: (on: boolean) => void;
  setZen: (on: boolean) => void;
  setMagazineColumns: (on: boolean) => void;
  setCardMiniMap: (on: boolean) => void;
  setCardMiniMapWidens: (on: boolean) => void;
  setTaskKeyNames: (on: boolean) => void;
  setPrivateDetailsShown: (shown: boolean) => void;
  setTradeoffChart: (chart: TradeoffChart) => void;
  setAmbientMusic: (on: boolean) => void;
  setAmbientPlaysWhenAway: (plays: boolean) => void;
  setAmbientVolume: (volume: number) => void;
  setAmbientStyle: (style: string) => void;
  /** Removes one of the person's own styles; the default plays if it was playing. */
  removeAmbientOwnStyle: (id: string) => void;
  setUsageUnit: (unit: UsageUnit) => void;
  setUsageWrapped: (choices: UsageWrappedSaved) => void;
  /** Keeps `day` as the day Wrapped last opened, unless it is already that day. */
  markWrappedOpened: (day: string) => void;
};

/** The window's state for a saved look. Idempotent, so an echo of its own write is a no-op. */
function lookOf(s: ShellState, appearance: Appearance, stackOnly: boolean): Partial<ShellState> {
  const overlay = isCardOverlayPage();
  const look = {
    theme: appearance.theme,
    colorTheme: appearance.colorTheme ?? null,
    ownColorThemes: appearance.ownColorThemes ?? NO_OWN_THEMES,
    defaultCardSize: appearance.defaultCardSize ?? "usual",
    keepCardsMaximized: appearance.keepCardsMaximized ?? false,
    cardsMaximized: appearance.cardsMaximized ?? false,
    size: appearance.size ?? 100,
    washStrength: appearance.washStrength ?? DEFAULT_APPEARANCE.washStrength ?? 0,
    crewLabels: crewLabelsOf(appearance),
    crewGrouping: appearance.crewGrouping ?? "computer",
    // The card overlay always shows the stack, one card alone, whatever view
    // the window keeps (docs/card-overlay.md). A save starts from the look on
    // disk, never from these, so the overlay leaves the window's look as it is.
    cardView: overlay || stackOnly ? "stack" : (appearance.cardView ?? "stack"),
    sideBySideViews: overlay ? false : (appearance.sideBySideViews ?? true),
    cardsRoom: overlay ? false : (appearance.cardsRoom ?? true),
    newOpensCards: appearance.newOpensCards ?? true,
    chatBesideWideCards: appearance.chatBesideWideCards ?? true,
    choiceLeavesAtOnce: appearance.choiceLeavesAtOnce ?? true,
    cardBack: appearance.cardBack ?? true,
    readCardsAloud: appearance.readCardsAloud ?? true,
    buildContents: appearance.buildContents ?? true,
    crewFinishesDeclared: appearance.crewFinishesDeclared ?? true,
    screenSteps: appearance.screenSteps ?? true,
    sendOpensConversation: appearance.sendOpensConversation ?? true,
    fastPathPresses: appearance.fastPathPresses ?? true,
    hatsLineHeight: appearance.hatsLineHeight ?? true,
    hatsCommandsTurnOn: appearance.hatsCommandsTurnOn ?? true,
    cursorlessCardCursor: appearance.cursorlessCardCursor ?? true,
    windowTitleNamesView: appearance.windowTitleNamesView ?? true,
    nextTabFollowsView: appearance.nextTabFollowsView ?? true,
    computerLinks: appearance.computerLinks ?? true,
    zenOffered: appearance.zenOffered ?? true,
    // A browser's page is in Zen only by its own press, never by the computer's window being in it.
    zen: isWebViewPage()
      ? (appearance.zenOffered ?? true) && s.zen
      : (appearance.zenOffered ?? true) && (appearance.zen ?? false),
    magazineColumns: appearance.magazineColumns ?? true,
    cardMiniMap: appearance.cardMiniMap ?? true,
    cardMiniMapWidens: appearance.cardMiniMapWidens ?? true,
    taskKeyNames: appearance.taskKeyNames ?? false,
    privateDetailsShown: appearance.privateDetailsShown ?? false,
    tradeoffChart: appearance.tradeoffChart ?? DEFAULT_TRADEOFF_CHART,
    ambientMusic: appearance.ambientMusic ?? false,
    ambientPlaysWhenAway: appearance.ambientPlaysWhenAway ?? false,
    ambientVolume: appearance.ambientVolume ?? DEFAULT_AMBIENT_VOLUME,
    ambientStyle: appearance.ambientStyle ?? DEFAULT_AMBIENT_STYLE,
    ambientOwnStyles: appearance.ambientOwnStyles ?? NO_OWN_STYLES,
    usageUnit: appearance.usageUnit ?? DEFAULT_USAGE_UNIT,
    usageWrapped: appearance.usageWrapped ?? null,
    usageWrappedOpened: appearance.usageWrappedOpened ?? null,
    language: appearance.language ?? null,
    fonts: appearance.fonts ?? NO_FONTS,
  } satisfies Partial<ShellState>;
  return Object.fromEntries(
    Object.entries(look).filter(([key, value]) =>
      key === "fonts" ||
      key === "ambientOwnStyles" ||
      key === "ownColorThemes" ||
      key === "usageWrapped"
        ? JSON.stringify(s[key]) !== JSON.stringify(value)
        : s[key as keyof typeof look] !== value,
    ),
  );
}

const NO_FONTS: FontChoices = {};
/** No own style saved. */
const NO_OWN_STYLES: SavedOwnStyle[] = [];
/** No own color theme saved. */
const NO_OWN_THEMES: SavedOwnTheme[] = [];

/** In one view the choice must surface even over a notification’s card or a conversation. */
function switchCardView(s: ShellState, cardView: CardView): Partial<ShellState> {
  const count = stackOf(s).length;
  const listOpen = count < LIST_LEAST;
  if (sideBySide(s)) {
    // Keep the saved choice for a narrower window without sliding the columns
    // or disturbing the conversation unless it occupies the requested list slot.
    const change = columnChange(
      { band: s.viewBand, count, conversation: s.conversation != null },
      cardView,
    );
    if (change !== "close") return { cardView, listOpen };
    forgetConversationVisit();
    return { cardView, listOpen, conversation: null };
  }
  if (s.conversation) forgetConversationVisit();
  return {
    cardView,
    listOpen,
    conversation: null,
    viewMove: moveTo(s, cardView === "list" && !listOpen ? "list" : "stack", "slide"),
  };
}

export function appearanceSlice(set: ShellSet, get: ShellGet): AppearanceSlice {
  let lookLoaded = false;
  let stackOnly = false;
  /** The choice whose write is running, so a refusal is told beside its own control. */
  let appearanceChoice: AppearanceChoice | null = null;

  /**
   * The one ordered writer of the look (../settings/settingSave.ts). A control
   * shows its choice at once; a refused write says why beside it, and the
   * window takes the saved look again. Only the last answer of a run of writes
   * is applied - the wash slider sends one per step - and a push from the core
   * gives way to the answers still owed.
   */
  const appearanceSave = new SettingSave<Appearance>(
    () => window.infinitary.settings.getAppearance(),
    (state) => {
      const s = get();
      const appearanceError =
        state.error && appearanceChoice ? { choice: appearanceChoice, message: state.error } : null;
      const change: Partial<ShellState> = {
        ...(!state.saving && state.value ? lookOf(s, state.value, stackOnly) : {}),
        ...(appearanceError?.choice !== s.appearanceError?.choice ||
        appearanceError?.message !== s.appearanceError?.message
          ? { appearanceError }
          : {}),
      };
      if (!state.saving && state.value) {
        // The first read restores the starting view without a slide. A local echo
        // has no cardView difference, so it cannot close a later conversation.
        if (lookLoaded && change.cardView)
          Object.assign(change, switchCardView(s, change.cardView));
        lookLoaded = true;
      }
      if (Object.keys(change).length > 0) set(change);
      if (!state.saving && state.value) {
        const { washStrength } = get();
        paintWash(washStrength);
      }
    },
  );

  /**
   * Writes one choice over the whole saved look (a Mac controlling another
   * keeps the look as sent, src/main/view/viewLook.ts), never over a choice
   * still shown but not saved: the wash after a refused theme keeps the saved theme.
   */
  function saveAppearance(
    choice: AppearanceChoice,
    change: Partial<Appearance>,
    removal?: OwnListRemoval,
  ): void {
    void appearanceSave.save(async () => {
      appearanceChoice = choice;
      // Remove takes the item off the one list before this window's pick that
      // gave way is saved, so the save's answer never brings it back. A window
      // facing a first mate from before the one list keeps its own, which the
      // save then carries.
      if (removal) await window.infinitary.settings.removeOwn(removal);
      const s = get();
      const saved = appearanceSave.state.value ?? {
        theme: s.theme,
        ...(s.colorTheme ? { colorTheme: s.colorTheme } : {}),
        ownColorThemes: s.ownColorThemes,
        defaultCardSize: s.defaultCardSize,
        keepCardsMaximized: s.keepCardsMaximized,
        cardsMaximized: s.cardsMaximized,
        size: s.size,
        washStrength: s.washStrength,
        showCrewModelNames: s.crewLabels !== "off",
        crewLabels: s.crewLabels,
        crewGrouping: s.crewGrouping,
        cardView: s.cardView,
        sideBySideViews: s.sideBySideViews,
        cardsRoom: s.cardsRoom,
        newOpensCards: s.newOpensCards,
        chatBesideWideCards: s.chatBesideWideCards,
        choiceLeavesAtOnce: s.choiceLeavesAtOnce,
        cardBack: s.cardBack,
        readCardsAloud: s.readCardsAloud,
        buildContents: s.buildContents,
        crewFinishesDeclared: s.crewFinishesDeclared,
        screenSteps: s.screenSteps,
        sendOpensConversation: s.sendOpensConversation,
        fastPathPresses: s.fastPathPresses,
        hatsLineHeight: s.hatsLineHeight,
        hatsCommandsTurnOn: s.hatsCommandsTurnOn,
        cursorlessCardCursor: s.cursorlessCardCursor,
        windowTitleNamesView: s.windowTitleNamesView,
        nextTabFollowsView: s.nextTabFollowsView,
        computerLinks: s.computerLinks,
        zenOffered: s.zenOffered,
        ...(s.zen && !isWebViewPage() ? { zen: true } : {}),
        magazineColumns: s.magazineColumns,
        cardMiniMap: s.cardMiniMap,
        cardMiniMapWidens: s.cardMiniMapWidens,
        taskKeyNames: s.taskKeyNames,
        ...(s.privateDetailsShown ? { privateDetailsShown: true } : {}),
        tradeoffChart: s.tradeoffChart,
        ambientMusic: s.ambientMusic,
        ambientPlaysWhenAway: s.ambientPlaysWhenAway,
        ambientVolume: s.ambientVolume,
        ambientStyle: s.ambientStyle,
        ambientOwnStyles: s.ambientOwnStyles,
        usageUnit: s.usageUnit,
        ...(s.usageWrapped ? { usageWrapped: s.usageWrapped } : {}),
        ...(s.usageWrappedOpened ? { usageWrappedOpened: s.usageWrappedOpened } : {}),
        ...(s.language ? { language: s.language } : {}),
        ...(Object.keys(s.fonts).length > 0 ? { fonts: s.fonts } : {}),
      };
      return window.infinitary.settings.setAppearance({ ...saved, ...change });
    });
  }

  return {
    // Replaced before the first render by the core's own value
    // (./preferences); the default is only what an unread core would say.
    theme: DEFAULT_APPEARANCE.theme,
    colorTheme: null,
    ownColorThemes: NO_OWN_THEMES,
    defaultCardSize: "usual",
    keepCardsMaximized: false,
    cardsMaximized: false,
    size: 100,
    washStrength: DEFAULT_APPEARANCE.washStrength ?? 0,
    crewLabels: DEFAULT_CREW_LABELS,
    crewGrouping: "computer",
    cardView: "stack",
    sideBySideViews: true,
    cardsRoom: true,
    newOpensCards: true,
    chatBesideWideCards: true,
    choiceLeavesAtOnce: true,
    cardBack: true,
    readCardsAloud: true,
    buildContents: true,
    crewFinishesDeclared: true,
    screenSteps: true,
    sendOpensConversation: true,
    fastPathPresses: true,
    hatsLineHeight: true,
    hatsCommandsTurnOn: true,
    cursorlessCardCursor: true,
    windowTitleNamesView: true,
    nextTabFollowsView: true,
    computerLinks: true,
    zenOffered: true,
    zen: false,
    magazineColumns: true,
    cardMiniMap: true,
    cardMiniMapWidens: true,
    taskKeyNames: false,
    privateDetailsShown: false,
    tradeoffChart: DEFAULT_TRADEOFF_CHART,
    ambientMusic: false,
    ambientPlaysWhenAway: false,
    ambientVolume: DEFAULT_AMBIENT_VOLUME,
    ambientStyle: DEFAULT_AMBIENT_STYLE,
    ambientOwnStyles: NO_OWN_STYLES,
    usageUnit: DEFAULT_USAGE_UNIT,
    usageWrapped: null,
    usageWrappedOpened: null,
    language: null,
    fonts: NO_FONTS,
    appearanceError: null,
    applyAppearance: (appearance) => appearanceSave.apply(appearance),
    setStackOnly: (on) => {
      if (on === stackOnly) return;
      stackOnly = on;
      if (appearanceSave.state.value) appearanceSave.apply(appearanceSave.state.value);
    },
    refreshAppearance: () => {
      void appearanceSave.refresh();
    },
    // The picker shows the choice at once, as every other control does; the
    // window's zoom follows only the size the core saved (src/main/windowSize.ts).
    setSize: (size) => {
      set({ size });
      saveAppearance("size", { size });
    },
    setDefaultCardSize: (defaultCardSize) => {
      set({ defaultCardSize });
      saveAppearance("defaultCardSize", { defaultCardSize });
    },
    // Turning it either way starts from restored, so it never maximizes a card on its own.
    setKeepCardsMaximized: (keepCardsMaximized) => {
      set({ keepCardsMaximized, cardsMaximized: false });
      saveAppearance("keepCardsMaximized", { keepCardsMaximized, cardsMaximized: false });
    },
    setCardsMaximized: (cardsMaximized) => {
      set({ cardsMaximized });
      saveAppearance("cardsMaximized", { cardsMaximized });
    },
    // Dark or Light is a look with no color theme: the core removes the saved one.
    setTheme: (theme) => {
      set({ theme, colorTheme: null });
      saveAppearance("theme", { theme, colorTheme: undefined });
    },
    setColorTheme: (colorTheme) => {
      const theme = themeOf(colorTheme, get().ownColorThemes)?.base;
      if (!theme) return;
      set({ theme, colorTheme });
      saveAppearance("theme", { theme, colorTheme });
    },
    removeOwnColorTheme: (id) => {
      const s = get();
      const ownColorThemes = s.ownColorThemes.filter((theme) => theme.id !== id);
      const colorTheme = s.colorTheme === id ? null : s.colorTheme;
      set({ ownColorThemes, colorTheme });
      // The Theme row holds Remove, so a refusal is told there.
      saveAppearance(
        "theme",
        { ownColorThemes, colorTheme: colorTheme ?? undefined },
        { kind: "theme", id },
      );
    },
    setWashStrength: (washStrength) => {
      set({ washStrength });
      paintWash(washStrength);
      saveAppearance("washStrength", { washStrength });
    },
    // Off is the look an older build reads as the switch off (`crewLabelsOf`).
    setCrewLabels: (crewLabels) => {
      set({ crewLabels });
      saveAppearance("crewLabels", { crewLabels, showCrewModelNames: crewLabels !== "off" });
    },
    setCrewGrouping: (crewGrouping) => {
      set({ crewGrouping });
      saveAppearance("crewGrouping", { crewGrouping });
    },
    setCardView: (cardView) => {
      set(switchCardView(get(), cardView));
      saveAppearance("cardView", { cardView });
    },
    setTaskKeyNames: (taskKeyNames) => {
      set({ taskKeyNames });
      saveAppearance("taskKeyNames", { taskKeyNames });
    },
    setTradeoffChart: (tradeoffChart) => {
      set({ tradeoffChart });
      saveAppearance("tradeoffChart", { tradeoffChart });
    },
    setSideBySideViews: (sideBySideViews) => {
      set({ sideBySideViews });
      saveAppearance("sideBySideViews", { sideBySideViews });
    },
    setCardsRoom: (cardsRoom) => {
      set({ cardsRoom });
      saveAppearance("cardsRoom", { cardsRoom });
    },
    setChatBesideWideCards: (chatBesideWideCards) => {
      set({ chatBesideWideCards });
      saveAppearance("chatBesideWideCards", { chatBesideWideCards });
    },
    setNewOpensCards: (newOpensCards) => {
      set({ newOpensCards });
      saveAppearance("newOpensCards", { newOpensCards });
    },
    setChoiceLeavesAtOnce: (choiceLeavesAtOnce) => {
      set({ choiceLeavesAtOnce });
      saveAppearance("choiceLeavesAtOnce", { choiceLeavesAtOnce });
    },
    setCardBack: (cardBack) => {
      set({ cardBack });
      saveAppearance("cardBack", { cardBack });
    },
    setCrewFinishesDeclared: (crewFinishesDeclared) => {
      set({ crewFinishesDeclared });
      saveAppearance("crewFinishesDeclared", { crewFinishesDeclared });
    },
    setScreenSteps: (screenSteps) => {
      set({ screenSteps });
      saveAppearance("screenSteps", { screenSteps });
      if (!screenSteps) screenStepsMode.leave();
    },
    setReadCardsAloud: (readCardsAloud) => {
      set({ readCardsAloud });
      saveAppearance("readCardsAloud", { readCardsAloud });
    },
    setBuildContents: (buildContents) => {
      set({ buildContents });
      saveAppearance("buildContents", { buildContents });
    },
    setFastPathPresses: (fastPathPresses) => {
      set({ fastPathPresses });
      saveAppearance("fastPathPresses", { fastPathPresses });
    },
    setSendOpensConversation: (sendOpensConversation) => {
      set({ sendOpensConversation });
      saveAppearance("sendOpensConversation", { sendOpensConversation });
    },
    setHatsLineHeight: (hatsLineHeight) => {
      set({ hatsLineHeight });
      saveAppearance("hatsLineHeight", { hatsLineHeight });
    },
    setHatsCommandsTurnOn: (hatsCommandsTurnOn) => {
      set({ hatsCommandsTurnOn });
      saveAppearance("hatsCommandsTurnOn", { hatsCommandsTurnOn });
    },
    setCursorlessCardCursor: (cursorlessCardCursor) => {
      set({ cursorlessCardCursor });
      saveAppearance("cursorlessCardCursor", { cursorlessCardCursor });
    },
    setPrivateDetailsShown: (privateDetailsShown) => {
      set({ privateDetailsShown });
      saveAppearance("privateDetailsShown", { privateDetailsShown });
    },
    setWindowTitleNamesView: (windowTitleNamesView) => {
      set({ windowTitleNamesView });
      saveAppearance("windowTitleNamesView", { windowTitleNamesView });
    },
    setNextTabFollowsView: (nextTabFollowsView) => {
      set({ nextTabFollowsView });
      saveAppearance("nextTabFollowsView", { nextTabFollowsView });
    },
    setComputerLinks: (computerLinks) => {
      set({ computerLinks });
      saveAppearance("computerLinks", { computerLinks });
    },

    // Off leaves Zen in the same save, so the window never keeps a mode it has no way out of.
    setZenOffered: (zenOffered) => {
      set(zenOffered ? { zenOffered } : { zenOffered, zen: false });
      saveAppearance("zenOffered", zenOffered ? { zenOffered } : { zenOffered, zen: false });
    },
    setZen: (zen) => {
      const s = get();
      const now = zen && s.zenOffered;
      if (now === s.zen) return;
      set({ zen: now });
      // The page asks its own full screen here, inside the press or key that came, which a browser requires.
      if (isWebViewPage()) setPageFullScreen(now);
      else saveAppearance("zen", { zen: now });
    },
    setMagazineColumns: (magazineColumns) => {
      set({ magazineColumns });
      saveAppearance("magazineColumns", { magazineColumns });
    },
    setCardMiniMap: (cardMiniMap) => {
      set({ cardMiniMap });
      saveAppearance("cardMiniMap", { cardMiniMap });
    },
    setCardMiniMapWidens: (cardMiniMapWidens) => {
      set({ cardMiniMapWidens });
      saveAppearance("cardMiniMapWidens", { cardMiniMapWidens });
    },
    setAmbientMusic: (ambientMusic) => {
      set({ ambientMusic });
      saveAppearance("ambientMusic", { ambientMusic });
    },
    setAmbientPlaysWhenAway: (ambientPlaysWhenAway) => {
      set({ ambientPlaysWhenAway });
      saveAppearance("ambientPlaysWhenAway", { ambientPlaysWhenAway });
    },
    setAmbientVolume: (ambientVolume) => {
      set({ ambientVolume });
      saveAppearance("ambientVolume", { ambientVolume });
    },
    setAmbientStyle: (ambientStyle) => {
      set({ ambientStyle });
      saveAppearance("ambientStyle", { ambientStyle });
    },
    removeAmbientOwnStyle: (id) => {
      const s = get();
      const ambientOwnStyles = s.ambientOwnStyles.filter((style) => style.id !== id);
      const ambientStyle = s.ambientStyle === id ? DEFAULT_AMBIENT_STYLE : s.ambientStyle;
      set({ ambientOwnStyles, ambientStyle });
      saveAppearance("ambientOwnStyles", { ambientOwnStyles, ambientStyle }, { kind: "style", id });
    },
    setUsageUnit: (usageUnit) => {
      set({ usageUnit });
      saveAppearance("usageUnit", { usageUnit });
    },
    setUsageWrapped: (usageWrapped) => {
      set({ usageWrapped });
      saveAppearance("usageWrapped", { usageWrapped });
    },
    markWrappedOpened: (usageWrappedOpened) => {
      if (get().usageWrappedOpened === usageWrappedOpened) return;
      set({ usageWrappedOpened });
      saveAppearance("usageWrappedOpened", { usageWrappedOpened });
    },
    // Following the computer is a look with no language: the core removes
    // the saved choice (src/core/storage/settingsStore.ts).
    setLanguage: (language) => {
      set({ language });
      saveAppearance("language", { language: language ?? undefined });
    },
    // A look with no fonts takes Infinitary's own: the core removes the row.
    setFont: (slot, family) => {
      const { [slot]: _was, ...others } = get().fonts;
      const fonts: FontChoices = family ? { ...others, [slot]: family } : others;
      set({ fonts });
      saveAppearance("fonts", { fonts: Object.keys(fonts).length > 0 ? fonts : undefined });
    },
  };
}
