import { CONSENT_KINDS, type ConsentKind } from "@shared/connector";
import type { Allowed } from "./connectorTools";

/** Each consent kind in a few words, for the program reading choose's description. */
// i18n-exempt: served to a connected program, which stays English
export const CONSENT_GLOSS: Record<ConsentKind, string> = {
  merge: "merge (a Merge)",
  discard: "discard (dropping a change unmerged)",
  request_write: "request_write (a write where a project lives)",
  allows: "allows (a yes a crewmate keeps for its task)",
  validation: "validation (a live validation approval)",
  required_action: "required_action (a step only the captain takes)",
  browser: "browser (taking over a task's browser)",
  integration: "integration (an integration's held call)",
  danger: "danger (a button marked dangerous)",
  standing: "standing (a yes that also stands for later writes)",
  app: "app (the app's other own buttons, such as moving the first mate or a task, adding a project or a run card, and one that opens a page in Infinitary's window)",
  secrets:
    "secrets (a Secrets approval; allowing one still asks the person to confirm on that computer)",
  connector:
    "connector (an admin: allowing or refusing another program, and setting what each may do)",
  spend: "spend (a choice of what may be spent: a cost, credits or a saved reset)",
  account: "account (an account's sign-in, its token or a switch to another)",
  install: "install (adding a panel or updating a computer)",
  stop: "stop (Stop task)",
};

/** Who lets a program do more, said where a refusal or a description names what it lacks. */
// i18n-exempt: served to a connected program, which stays English
export const WHO_ALLOWS = "only the captain, or a program the captain made an admin, can allow it";

/** Why a program not allowed to answer has no choose, said where it reads a card. */
// i18n-exempt: served to a connected program, which stays English
export const NOT_ANSWERING = `This program may not press a card's buttons or answer its questions: the captain did not allow it to answer cards, so choose, done and close_card are not served, and ${WHO_ALLOWS}, in Infinitary's Settings, Integrations.`;

/** Why a program not allowed to answer sends a reply's words without answers, said on reply. */
// i18n-exempt: served to a connected program, which stays English
export const NOT_ANSWERING_IN_REPLY = `This program may not send answers with a reply: giving a card's questions answers is answering cards, which the captain did not allow it, and ${WHO_ALLOWS}, in Infinitary's Settings, Integrations.`;

/** The buttons a program cannot press and why, from the grants the captain gave it. */
export function heldBack(allowed: Allowed): string {
  const held = CONSENT_KINDS.filter((kind) => allowed.grants.includes(kind));
  const lacked = CONSENT_KINDS.filter((kind) => !allowed.grants.includes(kind));
  // i18n-exempt: served to a connected program, which stays English
  const unless = allowed.grants.includes("connector")
    ? ", unless this program, as an admin, gives itself that consent with allow_program first"
    : "";
  // i18n-exempt: served to a connected program, which stays English
  const refused = allowed.limited
    ? "is refused and nothing runs: a program limited to one project holds no consent until the captain lifts the limit in Settings, Integrations"
    : allowed.asks === false
      ? `is refused, nothing runs, and the pick waits in Settings, Integrations, where the captain clicks it or ticks that consent for this program${unless}`
      : `is refused and nothing runs, but pressing it asks the captain on a card (once for each button) and keeps the pick in Settings, Integrations; press again once they allow it${unless}`;
  // i18n-exempt: served to a connected program, which stays English
  return [
    `A button that needs a consent is pressed only on its grant, and card and cards mark it needs_grant with each grant this program lacks for it. This program holds ${held.length > 0 ? held.join(", ") : "none"}${
      lacked.length > 0
        ? `, so a button needing ${lacked.map((kind) => CONSENT_GLOSS[kind]).join(", ")} ${refused}`
        : ""
    }.`,
    "A button marked window_only needs the person at a computer, so no grant opens it: one that goes to Secrets with what is typed or ticked in the window's own fields, or one that asks for an administrator's password there, or one that changes a setting, which only the captain's own press does.",
  ].join(" ");
}
