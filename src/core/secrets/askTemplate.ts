import type { WaitingSecretAsk } from "./asks";

/** What the host writes for a template: names, places, scopes and file marks, never a value. */
export function askTemplate(ask: Pick<WaitingSecretAsk, "fields">): string {
  // i18n-exempt: a comment line of the .env-style file the host writes, English like the format itself
  const lines = [
    "# Fill in each value, then drop this file on the ask card or in its drop folder.",
    "# A line that stays empty is read as nothing; delete it to leave that secret out.",
  ];
  for (const field of ask.fields) {
    lines.push("");
    // i18n-exempt: a comment line of the .env-style file the host writes, English like the format itself
    if (field.place) lines.push(`# Place: ${oneLine(field.place)}`);
    // i18n-exempt: a comment line of the .env-style file the host writes, English like the format itself
    if (field.scope) lines.push(`# Needs: ${oneLine(field.scope)}`);
    if (field.file === undefined) {
      lines.push(`${envName(field.name)}=`);
    } else {
      // i18n-exempt: a comment line of the .env-style file the host writes, English like the format itself
      lines.push(
        field.file === true
          ? "# Arrives as a whole file: drop it as it is, not copied into this file."
          : `# Arrives as a whole file named like ${oneLine(field.file)}: drop it as it is, not copied into this file.`,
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
