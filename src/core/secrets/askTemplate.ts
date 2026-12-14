import * as m from "@shared/i18n/messages.generated";
import { SECRET_ASK_CARD_WORDS } from "@shared/secrets";
import type { WaitingSecretAsk } from "./asks";

type Field = WaitingSecretAsk["fields"][number];

/**
 * The `.env` name each field has in a template, by field id. A name two
 * fields share (one secret in two places) takes its place after it, or its
 * position, so a file's line always names one field; the template and the
 * reader of a dropped file both come here.
 */
export function templateNames(fields: readonly Pick<Field, "id" | "name" | "place">[]) {
  const names = new Map<string, string>();
  const used = new Set<string>();
  for (const [at, field] of fields.entries()) {
    const base = envName(field.name);
    const clashes = fields.filter((other) => envName(other.name) === base).length > 1;
    let name = clashes ? `${base}_${field.place ? envName(field.place) : at + 1}` : base;
    while (used.has(name)) name = `${name}_${at + 1}`;
    used.add(name);
    names.set(field.id, name);
  }
  return names;
}

/** What the host writes for a template: names, places, scopes and file marks, never a value. */
export function askTemplate(ask: Pick<WaitingSecretAsk, "fields">): string {
  const words = SECRET_ASK_CARD_WORDS;
  const names = templateNames(ask.fields);
  const lines = [`# ${m.secretsAskTemplateIntro()}`, `# ${m.secretsAskTemplateEmpty()}`];
  for (const field of ask.fields) {
    lines.push("");
    if (field.place) lines.push(`# ${oneLine(words.place(field.place))}`);
    if (field.scope) lines.push(`# ${oneLine(words.scope(field.scope))}`);
    if (field.file === undefined) {
      lines.push(`${names.get(field.id)}=`);
    } else {
      lines.push(
        `# ${oneLine(words.file(field.file))}. ${m.secretsAskTemplateAsIs()}`,
        `# ${oneLine(field.name)}`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

function oneLine(text: string): string {
  return text.replace(/[\r\n]+/g, " ").trim();
}

/** The `.env` name a secret's own name reads as: letters, digits and underscores. */
export function envName(name: string): string {
  const upper = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return /^[A-Z_]/.test(upper) ? upper : `SECRET_${upper}`;
}
