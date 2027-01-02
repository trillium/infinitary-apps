import { hasSince16, speaksSince } from "@shared/contractFeatures";
import { isPhoneSystem } from "@shared/devices";
import { updateComputerOf } from "@shared/deviceUpdateNudge";
import {
  ALLOW_CLOUD_OP,
  CLOUD_TO_COMPUTER_OP,
  INTERRUPT_FIRSTMATE_OP,
  KEEP_SANDBOX_OP,
  LEAVE_SANDBOX_OP,
} from "@shared/hostOps";
import { said, saidMark } from "@shared/i18n/said";
import { SECRET_BRING_ELSEWHERE_HIDDEN, SECRET_BRING_ELSEWHERE_SHOWN } from "@shared/secretBring";
import {
  SECRET_GIVE_ASKS_HIDDEN,
  SECRET_GIVE_ASKS_SHOWN,
  SECRET_GIVE_NO_ALLOW_HIDDEN,
  SECRET_GIVE_NO_ALLOW_SHOWN,
} from "@shared/secretGive";
import { type SecretUseAnswer, secretUseAnswerOf } from "@shared/secretUseAnswer";
import { CHANGE_SETTING_OP } from "@shared/settingPress";
import { contractChange, listsChange } from "./contractChanges";

/** Asking to keep a secret (`secrets-ask.md`). */
const SECRETS_ASK = contractChange("secrets-ask");
/** Bringing secrets from another tool (`secrets-bring.md`). */
const SECRETS_BRING = contractChange("secrets-bring");
/** A dropped file for an ask, with a scope and a file mark on its secrets (`secrets-ask-file.md`). */
const SECRETS_ASK_FILE = contractChange("secrets-ask-file");

/** Handing a kept secret to a connection (`secret-gives-elsewhere.md`). */
const SECRET_GIVES_ELSEWHERE = contractChange("secret-gives-elsewhere");
/** The give card's one Allow (`answersForUse.ts`). */
const GIVE_ANSWER: SecretUseAnswer = "allow-give";

/** A card's Use a saved reset (`use-saved-reset.md`). */
const USE_SAVED_RESET = contractChange("use-saved-reset");

/** A run-out card's Use saved resets on their own (`auto-saved-resets.md`). */
const AUTO_SAVED_RESETS = contractChange("auto-saved-resets");

/** The event screen's offer card's Turn on (`event-screen-offer.md`). */
const EVENT_SCREEN_OFFER = contractChange("event-screen-offer");

/** A rule's run card's Send my picks and Not now (`run-card.md`). */
const RUN_CARD = contractChange("run-card");

/** A card's Open Wrapped, an open effect on the Wrapped view (`card-open-wrapped.md`). */
const CARD_OPEN_WRAPPED = contractChange("card-open-wrapped");
/** A curated card page's note and the press that opens it (`card-pages.md`). */
const CARD_PAGES = contractChange("card-pages");

/** The move-back offer's Stay button (`move-back-stay.md`). */
const MOVE_BACK_STAY = contractChange("move-back-stay");
/** The connect card's host operations and the connector mark (`connector-services.md`). */
export const CONNECTOR_SERVICES = contractChange("connector-services");

/** A Claude sign-in card's Use a setup token button (`setup-token-choice.md`). */
const SETUP_TOKEN_CHOICE = contractChange("setup-token-choice");

/** A Claude sign-in card's Use a setup token that makes the token on a computer (`setup-token-mint-on-work.md`). */
const SETUP_TOKEN_MINT = contractChange("setup-token-mint-on-work");

/** Declining an app-raised offer (`offer-answers.md`). */
const OFFER_ANSWERS = contractChange("offer-answers");

/** A computer's update card runs its update on the home with `update-computer` (`update-computer.md`). */
const UPDATE_COMPUTER = contractChange("update-computer");

/** A setting's own card, whose button changes it (`setting-press.md`). */
const SETTING_PRESS = contractChange("setting-press");

/** Interrupt on the first mate's quiet card (`interrupt-first-mate.md`). */
const INTERRUPT_FIRST_MATE = contractChange("interrupt-first-mate");

/** Cloud sandbox in Runs on, and the card that asks before code goes there (`runs-on-cloud.md`). */
export const RUNS_ON_CLOUD = contractChange("runs-on-cloud");

/** The card that asks before a started task leaves its cloud sandbox (`leave-sandbox.md`). */
const LEAVE_SANDBOX = contractChange("leave-sandbox");

/** Major 15 includes this button; older read-only views still need its historical name. */
export function readsTaskAllow(version: string, changes?: readonly string[]): boolean {
  return speaksSince(version, "15.0.0") || (changes?.includes("integration-task-allow") ?? false);
}

/**
 * Whether a view reads the Keep going on credits button: a desktop view has
 * it from major 16, or lists `keep-going-on-credits` on major 15
 * (`hasSince16`); the phone reads a host effect's operation as text.
 */
export function readsKeepGoing(
  version: string | undefined,
  changes?: readonly string[],
  system?: string,
): boolean {
  return isPhoneSystem(system) || hasSince16(version, changes, "keep-going-on-credits");
}

/**
 * Whether a view draws the masked fields of an ask to keep a secret and
 * sends their values (`secrets-ask.md`): only a view, desktop or phone,
 * that lists the change. One without it reads the ask's words and its
 * line saying where to answer, with no Keep button.
 */
export function readsSecretKeep(changes?: readonly string[]): boolean {
  return listsChange(changes, SECRETS_ASK);
}

/**
 * Whether a view reads an ask's drop strip, scope and file marks
 * (`secrets-ask-file.md`). One without it gets the same Keep offer without
 * them, because it reads the offer strictly and would draw no Keep at all.
 */
export function readsSecretFile(changes?: readonly string[]): boolean {
  return listsChange(changes, SECRETS_ASK_FILE);
}

/**
 * Whether a view reads the event screen offer's Turn on
 * (`event-screen-offer.md`): a desktop view that lists the change; the phone
 * reads a host effect's operation as text. One without it gets the card with
 * Not now alone, and its words name Settings.
 */
export function readsEventScreenOffer(changes?: readonly string[], system?: string): boolean {
  return isPhoneSystem(system) || listsChange(changes, EVENT_SCREEN_OFFER);
}

/**
 * Whether a view reads a rule's run card's buttons (`run-card.md`): a
 * desktop view that lists the change; the phone reads a host effect's
 * operation as text. One without it reads the card's rows with no button,
 * and answers them from a view that has it.
 */
export function readsRunCard(changes?: readonly string[], system?: string): boolean {
  return isPhoneSystem(system) || listsChange(changes, RUN_CARD);
}

/**
 * Whether a view draws the tick rows of a bring card and sends the ticked
 * rows (`secrets-bring.md`): only a view that lists the change. One without
 * it reads the card's words, with no Bring into Secrets button.
 */
export function readsSecretBring(changes?: readonly string[]): boolean {
  return listsChange(changes, SECRETS_BRING);
}

/**
 * Whether a view draws the give card's Allow (`secret-gives-elsewhere.md`): a
 * desktop view that lists the change; the phone says itself where to press an
 * answer it does not know. One without it gets the card with Not now alone,
 * and the card's words say where to press Allow.
 */
export function readsSecretGive(changes?: readonly string[], system?: string): boolean {
  return isPhoneSystem(system) || listsChange(changes, SECRET_GIVES_ELSEWHERE);
}

/**
 * Whether a view reads a card's Use a saved reset (`use-saved-reset.md`):
 * only a view that lists the change, since without it the click's way on,
 * the account's row in Settings, does nothing there.
 */
export function readsSavedReset(changes?: readonly string[]): boolean {
  return listsChange(changes, USE_SAVED_RESET);
}

/**
 * Whether a view reads a run-out card's Use saved resets on their own
 * (`auto-saved-resets.md`): only a view that lists the change, since
 * without it the account's row the click opens does not turn it on there.
 */
export function readsAutoSavedResets(changes?: readonly string[]): boolean {
  return listsChange(changes, AUTO_SAVED_RESETS);
}

/**
 * Whether a view reads a card's open effect on Wrapped (`card-open-wrapped.md`):
 * a desktop or phone view that lists the change. One without it reads the
 * target as a closed set, so it gets the card without that button.
 */
export function readsOpenWrapped(changes?: readonly string[]): boolean {
  return listsChange(changes, CARD_OPEN_WRAPPED);
}

/**
 * Whether a view reads the move-back offer's Stay button (`move-back-stay.md`):
 * a desktop view that lists the change; the phone reads a host effect's
 * operation as text. One without it gets the card with Move back alone.
 */
export function readsMoveBackStay(changes?: readonly string[], system?: string): boolean {
  return isPhoneSystem(system) || listsChange(changes, MOVE_BACK_STAY);
}

/**
 * Whether a view reads the `decline-offer` host op (`offer-answers.md`): a
 * desktop view that lists the change; the phone reads a host effect's
 * operation as text. One without it gets those buttons with no `effect`, so
 * the card still parses and the click still records the no on the home.
 */
export function readsOfferAnswers(changes?: readonly string[], system?: string): boolean {
  return isPhoneSystem(system) || listsChange(changes, OFFER_ANSWERS);
}

/**
 * Whether a view reads the connect card's host operations and the press
 * card's buttons: a desktop view that lists `connector-services`, and a
 * phone of any build, which reads a host effect's operation as text and
 * sends the press to the home, as it does for `update-computer`. A phone
 * still reads no service's mark nor the list of services (`readsConnector`).
 */
export function readsConnectorButtons(changes?: readonly string[], system?: string): boolean {
  return isPhoneSystem(system) || listsChange(changes, CONNECTOR_SERVICES);
}

/**
 * Whether a view reads `update-computer` (`update-computer.md`): a desktop
 * view that lists the change; the phone reads a host effect's operation as
 * text and sends one it does not hold as a plain choice. One without it gets
 * the buttons as open effects on Devices, which its own window runs.
 */
export function readsUpdateComputer(changes?: readonly string[], system?: string): boolean {
  return isPhoneSystem(system) || listsChange(changes, UPDATE_COMPUTER);
}

/**
 * Whether a view reads a connected service's mark and the list of services
 * (`connector-services.md`): a view that lists the change. One without it
 * reads a record's `through` as a closed set, so it gets the record without a
 * service's mark. The card's buttons go by `readsConnectorButtons`, which a
 * phone of any build reads.
 */
export function readsConnector(changes?: readonly string[]): boolean {
  return listsChange(changes, CONNECTOR_SERVICES);
}

/**
 * Whether a view reads the Use a setup token button (`setup-token-choice.md`):
 * a view that lists the change; one without it gets the card with Sign in alone.
 */
export function readsSetupTokenChoice(changes?: readonly string[]): boolean {
  return listsChange(changes, SETUP_TOKEN_CHOICE);
}

/**
 * Whether a view reads the `mint-setup-token` operation and the `mintToken`
 * field of an open effect (`setup-token-mint-on-work.md`): one without the
 * change gets the card with Sign in alone.
 */
export function readsSetupTokenMint(changes?: readonly string[]): boolean {
  return listsChange(changes, SETUP_TOKEN_MINT);
}

/**
 * Whether a view reads a card page's note buttons and the answer to Open the
 * page (`card-pages.md`): a view that lists the change. One without it reads
 * a host operation as a closed set, so it gets the note with no buttons.
 */
export function readsCardPages(changes?: readonly string[]): boolean {
  return listsChange(changes, CARD_PAGES);
}

/**
 * Whether a view reads the button of a setting's own card (`setting-press.md`):
 * a desktop view that lists the change; the phone reads a host effect's
 * operation as text. One without it gets the card with Not now alone and a
 * line saying where to answer it.
 */
export function readsSettingPress(changes?: readonly string[], system?: string): boolean {
  return isPhoneSystem(system) || listsChange(changes, SETTING_PRESS);
}

/**
 * Whether a view reads the `interrupt-firstmate` host op
 * (`interrupt-first-mate.md`): a desktop view that lists the change; the phone
 * reads a host effect's operation as text. One without it gets the button with
 * no `effect`, and its click still interrupts at the home.
 */
export function readsInterrupt(changes?: readonly string[], system?: string): boolean {
  return isPhoneSystem(system) || listsChange(changes, INTERRUPT_FIRST_MATE);
}

/**
 * Whether a view reads the buttons of the card that asks before a project's
 * code goes to a cloud account (`runs-on-cloud.md`): a desktop view that lists
 * the change; the phone reads a host effect's operation as text. One without
 * it gets both buttons with no `effect`, and the click acts at the home.
 */
export function readsCloudAsk(changes?: readonly string[], system?: string): boolean {
  return isPhoneSystem(system) || listsChange(changes, RUNS_ON_CLOUD);
}

/**
 * Whether a view reads the buttons of the card that asks before a started
 * task leaves its cloud sandbox (`leave-sandbox.md`), as `readsCloudAsk` reads
 * the card that asks before code goes there.
 */
export function readsSandboxAsk(changes?: readonly string[], system?: string): boolean {
  return isPhoneSystem(system) || listsChange(changes, LEAVE_SANDBOX);
}

/** Which card buttons an older view reads strictly, and so must not be sent. */
export interface ActionReads {
  /** Allow for the rest of this task (`readsTaskAllow`). */
  taskAllow: boolean;
  /** Keep going on credits (`readsKeepGoing`). */
  keepGoing: boolean;
  /** Keep in Secrets on an ask to keep a secret (`readsSecretKeep`); absent reads as true. */
  secretKeep?: boolean;
  /** The drop strip and marks on an ask's Keep offer (`readsSecretFile`); absent reads as true. */
  secretFile?: boolean;
  /** Turn on on the event screen's offer (`readsEventScreenOffer`); absent reads as true. */
  eventScreen?: boolean;
  /** Bring into Secrets on a bring card (`readsSecretBring`); absent reads as true. */
  secretBring?: boolean;
  /** Allow on a give card (`readsSecretGive`); absent reads as true. */
  secretGive?: boolean;
  /** Use a saved reset on a spent-allowance or run-out card (`readsSavedReset`); absent reads as true. */
  savedReset?: boolean;
  /** Use saved resets on their own on a run-out card (`readsAutoSavedResets`); absent reads as true. */
  autoSavedResets?: boolean;
  /** Send my picks and Not now on a run card (`readsRunCard`); absent reads as true. */
  runCard?: boolean;
  /** Open Wrapped, an open effect on the Wrapped view (`readsOpenWrapped`); absent reads as true. */
  openWrapped?: boolean;
  /** Stay on the move-back offer (`readsMoveBackStay`); absent reads as true. */
  moveBackStay?: boolean;
  /** Declining an app-raised offer (`readsOfferAnswers`); absent reads as true. */
  offerAnswers?: boolean;
  /** A service's mark and the list of services (`readsConnector`); absent reads as true. */
  connector?: boolean;
  /** The connect card's and press card's buttons (`readsConnectorButtons`); absent reads as true. */
  connectorButtons?: boolean;
  /** Use a setup token on a Claude sign-in card (`readsSetupTokenChoice`); absent reads as true. */
  setupTokenChoice?: boolean;
  /** Use a setup token that makes the token (`readsSetupTokenMint`); absent reads as true. */
  setupTokenMint?: boolean;
  /** Update it and Match as `update-computer` (`readsUpdateComputer`); absent reads as true. */
  updateComputer?: boolean;
  /** A card page's Open the page and End the page (`readsCardPages`); absent reads as true. */
  cardPages?: boolean;
  /** The button of a setting's own card (`readsSettingPress`); absent reads as true. */
  settingPress?: boolean;
  /** Interrupt on the first mate's quiet card (`readsInterrupt`); absent reads as true. */
  interrupt?: boolean;
  /** Both buttons of the card that asks before code goes to a cloud account (`readsCloudAsk`); absent reads as true. */
  cloudAsk?: boolean;
  /** Both buttons of the card that asks before a task leaves its cloud sandbox (`readsSandboxAsk`); absent reads as true. */
  sandboxAsk?: boolean;
}

/** Which buttons a view reads, from what its hello says. */
export function actionReadsFor(hello: {
  protocolVersion: string;
  changes?: readonly string[];
  system?: string;
}): ActionReads {
  return {
    taskAllow: readsTaskAllow(hello.protocolVersion, hello.changes),
    keepGoing: readsKeepGoing(hello.protocolVersion, hello.changes, hello.system),
    secretKeep: readsSecretKeep(hello.changes),
    secretFile: readsSecretFile(hello.changes),
    eventScreen: readsEventScreenOffer(hello.changes, hello.system),
    secretBring: readsSecretBring(hello.changes),
    secretGive: readsSecretGive(hello.changes, hello.system),
    savedReset: readsSavedReset(hello.changes),
    autoSavedResets: readsAutoSavedResets(hello.changes),
    runCard: readsRunCard(hello.changes, hello.system),
    openWrapped: readsOpenWrapped(hello.changes),
    moveBackStay: readsMoveBackStay(hello.changes, hello.system),
    offerAnswers: readsOfferAnswers(hello.changes, hello.system),
    connector: readsConnector(hello.changes),
    connectorButtons: readsConnectorButtons(hello.changes, hello.system),
    setupTokenChoice: readsSetupTokenChoice(hello.changes),
    setupTokenMint: readsSetupTokenMint(hello.changes),
    updateComputer: readsUpdateComputer(hello.changes, hello.system),
    cardPages: readsCardPages(hello.changes),
    settingPress: readsSettingPress(hello.changes, hello.system),
    interrupt: readsInterrupt(hello.changes, hello.system),
    cloudAsk: readsCloudAsk(hello.changes, hello.system),
    sandboxAsk: readsSandboxAsk(hello.changes, hello.system),
  };
}

/** The markers only a frame carrying one of those buttons holds, so most frames pass as they are. */
const TASK_ALLOW_MARK = '"integration":"task"';
const KEEP_GOING_MARK = '"op":"keep-going-on-credits"';
const SECRET_KEEP_MARK = '"op":"secrets-keep"';
const EVENT_SCREEN_MARK = '"op":"turn-on-event-screen"';
const SECRET_BRING_MARK = '"op":"secrets-bring"';
const SECRET_GIVE_MARK = `"arg":"${GIVE_ANSWER}:`;
const SAVED_RESET_MARK = '"op":"use-saved-reset"';
const AUTO_SAVED_RESETS_MARK = '"op":"use-saved-resets"';
const RUN_CARD_MARK = '"op":"answer-run-card"';
const OPEN_WRAPPED_MARK = '"target":"wrapped"';
const MOVE_BACK_STAY_MARK = '"op":"decline-move-back"';
const OFFER_ANSWERS_MARK = '"op":"decline-offer"';
const CONNECTOR_ALLOW_MARK = '"op":"connector-allow"';
const CONNECTOR_DECLINE_MARK = '"op":"connector-decline"';
const CONNECTOR_THROUGH_MARK = '"through":"connector:';
const SETUP_TOKEN_MARK = '"op":"use-setup-token"';
const SETUP_TOKEN_MINT_MARK = '"op":"mint-setup-token"';
const UPDATE_COMPUTER_MARK = '"op":"update-computer"';
const CARD_PAGE_MARKS = ['"op":"open-card-page"', '"op":"end-card-page"'];
const CARD_PAGE_OPS = new Set(["open-card-page", "end-card-page"]);
const CONNECTOR_OPS = new Set(["connector-allow", "connector-decline"]);
const INTERRUPT_MARK = `"op":"${INTERRUPT_FIRSTMATE_OP}"`;
const CLOUD_ASK_MARK = `"op":"${ALLOW_CLOUD_OP}"`;
const SANDBOX_ASK_MARK = `"op":"${LEAVE_SANDBOX_OP}"`;
const SETTING_PRESS_MARK = `"op":"${CHANGE_SETTING_OP}"`;

function effectOf(action: unknown): {
  kind?: unknown;
  integration?: unknown;
  op?: unknown;
  arg?: unknown;
  target?: unknown;
} {
  return (action as { effect?: { kind?: unknown } } | null)?.effect ?? {};
}

function isSettingPressAction(action: unknown): boolean {
  const effect = effectOf(action);
  return effect.kind === "host" && effect.op === CHANGE_SETTING_OP;
}

function givesSecret(action: unknown): boolean {
  const { kind, op, arg } = effectOf(action);
  return (
    kind === "host" &&
    op === "secrets-decision" &&
    typeof arg === "string" &&
    secretUseAnswerOf(arg) === GIVE_ANSWER
  );
}

function unread(action: unknown, reads: ActionReads): boolean {
  const effect = effectOf(action);
  if (!reads.taskAllow && effect.kind === "request_write" && effect.integration === "task")
    return true;
  if (reads.secretKeep === false && effect.kind === "host" && effect.op === "secrets-keep")
    return true;
  if (reads.eventScreen === false && effect.kind === "host" && effect.op === "turn-on-event-screen")
    return true;
  if (reads.secretBring === false && effect.kind === "host" && effect.op === "secrets-bring")
    return true;
  if (reads.secretGive === false && givesSecret(action)) return true;
  if (reads.savedReset === false && effect.kind === "host" && effect.op === "use-saved-reset")
    return true;
  if (reads.autoSavedResets === false && effect.kind === "host" && effect.op === "use-saved-resets")
    return true;
  if (reads.runCard === false && effect.kind === "host" && effect.op === "answer-run-card")
    return true;
  if (reads.openWrapped === false && effect.kind === "open" && effect.target === "wrapped")
    return true;
  if (reads.moveBackStay === false && effect.kind === "host" && effect.op === "decline-move-back")
    return true;
  if (
    reads.connectorButtons === false &&
    effect.kind === "host" &&
    typeof effect.op === "string" &&
    CONNECTOR_OPS.has(effect.op)
  )
    return true;
  if (reads.setupTokenChoice === false && effect.kind === "host" && effect.op === "use-setup-token")
    return true;
  if (reads.setupTokenMint === false && effect.kind === "host" && effect.op === "mint-setup-token")
    return true;
  if (
    reads.cardPages === false &&
    effect.kind === "host" &&
    typeof effect.op === "string" &&
    CARD_PAGE_OPS.has(effect.op)
  )
    return true;
  if (reads.settingPress === false && isSettingPressAction(action)) return true;
  return !reads.keepGoing && effect.kind === "host" && effect.op === "keep-going-on-credits";
}

/** An ask's Keep offer without what only a view listing `secrets-ask-file` reads. */
function plainKeepOffer(action: unknown, reads: ActionReads): unknown {
  if (reads.secretFile !== false || !action || typeof action !== "object") return action;
  const effect = effectOf(action);
  if (effect.kind !== "host" || effect.op !== "secrets-keep") return action;
  const arg = (effect as { arg?: unknown }).arg;
  if (typeof arg !== "string") return action;
  try {
    const offer = JSON.parse(arg) as { fields?: Record<string, unknown>[] } & Record<
      string,
      unknown
    >;
    const { drop: _d, template: _t, ...rest } = offer;
    const plain = {
      ...rest,
      fields: (offer.fields ?? []).map(({ scope: _s, file: _f, filled: _l, ...field }) => field),
    };
    return {
      ...(action as Record<string, unknown>),
      effect: { ...(effect as Record<string, unknown>), arg: JSON.stringify(plain) },
    };
  } catch {
    return action;
  }
}

/** Leaves the button without an effect the view cannot read: the home acts on the one it keeps. */
function stripUnreadEffect(action: unknown, reads: ActionReads): unknown {
  if (!action || typeof action !== "object") return action;
  const effect = effectOf(action);
  if (
    effect.kind === "host" &&
    ((reads.offerAnswers === false && effect.op === "decline-offer") ||
      (reads.interrupt === false && effect.op === INTERRUPT_FIRSTMATE_OP) ||
      (reads.cloudAsk === false &&
        (effect.op === ALLOW_CLOUD_OP || effect.op === CLOUD_TO_COMPUTER_OP)) ||
      (reads.sandboxAsk === false &&
        (effect.op === LEAVE_SANDBOX_OP || effect.op === KEEP_SANDBOX_OP)))
  ) {
    const { effect: _stripped, ...rest } = action as Record<string, unknown>;
    return rest;
  }
  return action;
}

/**
 * A view without `update-computer` reads the button as what it was: the open
 * effect on Devices that updates the computer on arrival, its own window's.
 */
function updateComputerAsOpen(action: unknown, reads: ActionReads): unknown {
  if (reads.updateComputer !== false || !action || typeof action !== "object") return action;
  const effect = effectOf(action) as { kind?: unknown; op?: unknown; arg?: unknown };
  if (effect.kind !== "host" || effect.op !== "update-computer" || typeof effect.arg !== "string")
    return action;
  return {
    ...(action as Record<string, unknown>),
    effect: { kind: "open", target: "devices", update: updateComputerOf(effect.arg) },
  };
}

export function withoutUnreadActions(value: unknown, reads: ActionReads): unknown {
  if (
    reads.taskAllow &&
    reads.keepGoing &&
    reads.secretKeep !== false &&
    reads.secretFile !== false &&
    reads.eventScreen !== false &&
    reads.secretBring !== false &&
    reads.secretGive !== false &&
    reads.savedReset !== false &&
    reads.autoSavedResets !== false &&
    reads.runCard !== false &&
    reads.openWrapped !== false &&
    reads.moveBackStay !== false &&
    reads.offerAnswers !== false &&
    reads.connector !== false &&
    reads.connectorButtons !== false &&
    reads.setupTokenChoice !== false &&
    reads.setupTokenMint !== false &&
    reads.updateComputer !== false &&
    reads.cardPages !== false &&
    reads.settingPress !== false &&
    reads.interrupt !== false &&
    reads.cloudAsk !== false &&
    reads.sandboxAsk !== false
  )
    return value;
  if (Array.isArray(value)) return value.map((entry) => withoutUnreadActions(entry, reads));
  if (!value || typeof value !== "object") return value;
  const actions = (value as { actions?: unknown }).actions;
  // A bring card that loses Bring into Secrets shows its line saying where to pick.
  const bringLeft =
    reads.secretBring === false &&
    Array.isArray(actions) &&
    actions.some((action) => {
      const effect = effectOf(action);
      return effect.kind === "host" && effect.op === "secrets-bring";
    });
  const pressLeft =
    reads.settingPress === false && Array.isArray(actions) && actions.some(isSettingPressAction);
  const giveLeft =
    reads.secretGive === false && Array.isArray(actions) && actions.some(givesSecret);
  const entries = Object.entries(value).map(([key, entry]) => [
    key,
    key === "actions" && Array.isArray(entry)
      ? entry
          .filter((action) => !unread(action, reads))
          .map((action) =>
            withoutUnreadActions(
              plainKeepOffer(updateComputerAsOpen(stripUnreadEffect(action, reads), reads), reads),
              reads,
            ),
          )
      : key === "body" && bringLeft && typeof entry === "string"
        ? entry.replace(SECRET_BRING_ELSEWHERE_HIDDEN, SECRET_BRING_ELSEWHERE_SHOWN)
        : key === "body" && pressLeft && typeof entry === "string"
          ? `${entry}${saidMark(said("devicesPressElsewhere"), "p")}`
          : key === "body" && giveLeft && typeof entry === "string"
            ? entry
                .replace(SECRET_GIVE_ASKS_SHOWN, SECRET_GIVE_ASKS_HIDDEN)
                .replace(SECRET_GIVE_NO_ALLOW_HIDDEN, SECRET_GIVE_NO_ALLOW_SHOWN)
            : withoutUnreadActions(entry, reads),
  ]);
  return Object.fromEntries(entries);
}

export function frameWithoutUnreadActions(text: string, reads: ActionReads): string {
  const carries =
    (!reads.taskAllow && text.includes(TASK_ALLOW_MARK)) ||
    (!reads.keepGoing && text.includes(KEEP_GOING_MARK)) ||
    (reads.secretKeep === false && text.includes(SECRET_KEEP_MARK)) ||
    (reads.secretFile === false && text.includes(SECRET_KEEP_MARK)) ||
    (reads.eventScreen === false && text.includes(EVENT_SCREEN_MARK)) ||
    (reads.secretBring === false && text.includes(SECRET_BRING_MARK)) ||
    (reads.secretGive === false && text.includes(SECRET_GIVE_MARK)) ||
    (reads.savedReset === false && text.includes(SAVED_RESET_MARK)) ||
    (reads.autoSavedResets === false && text.includes(AUTO_SAVED_RESETS_MARK)) ||
    (reads.runCard === false && text.includes(RUN_CARD_MARK)) ||
    (reads.openWrapped === false && text.includes(OPEN_WRAPPED_MARK)) ||
    (reads.moveBackStay === false && text.includes(MOVE_BACK_STAY_MARK)) ||
    (reads.offerAnswers === false && text.includes(OFFER_ANSWERS_MARK)) ||
    (reads.connectorButtons === false &&
      (text.includes(CONNECTOR_ALLOW_MARK) || text.includes(CONNECTOR_DECLINE_MARK))) ||
    (reads.setupTokenChoice === false && text.includes(SETUP_TOKEN_MARK)) ||
    (reads.setupTokenMint === false && text.includes(SETUP_TOKEN_MINT_MARK)) ||
    (reads.updateComputer === false && text.includes(UPDATE_COMPUTER_MARK)) ||
    (reads.cardPages === false && CARD_PAGE_MARKS.some((mark) => text.includes(mark))) ||
    (reads.settingPress === false && text.includes(SETTING_PRESS_MARK)) ||
    (reads.interrupt === false && text.includes(INTERRUPT_MARK)) ||
    (reads.cloudAsk === false && text.includes(CLOUD_ASK_MARK)) ||
    (reads.sandboxAsk === false && text.includes(SANDBOX_ASK_MARK));
  return carries ? JSON.stringify(withoutUnreadActions(JSON.parse(text), reads)) : text;
}

export function withoutTaskAllow(value: unknown): unknown {
  return withoutUnreadActions(value, { taskAllow: false, keepGoing: true });
}

export function frameWithoutTaskAllow(text: string): string {
  return frameWithoutUnreadActions(text, { taskAllow: false, keepGoing: true });
}

/**
 * A value on any channel without a connected service's mark, for a view that
 * does not read it: its `through` key is dropped, so a service's line is
 * shown as the window's own, with no mark and no name.
 */
export function withoutConnectorMarks(value: unknown, reads: ActionReads): unknown {
  if (reads.connector !== false) return value;
  if (Array.isArray(value)) return value.map((entry) => withoutConnectorMarks(entry, reads));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, entry]) =>
      key === "through" && typeof entry === "string" && entry.startsWith("connector:")
        ? []
        : [[key, withoutConnectorMarks(entry, reads)]],
    ),
  );
}

export function frameWithoutConnectorMarks(text: string, reads: ActionReads): string {
  return reads.connector === false && text.includes(CONNECTOR_THROUGH_MARK)
    ? JSON.stringify(withoutConnectorMarks(JSON.parse(text), reads))
    : text;
}
