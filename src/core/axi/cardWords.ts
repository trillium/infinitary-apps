/**
 * What a card's body says and asks, in plain words: shared by the command
 * (`captainCommands.ts`) and the connector's tools (`../connector`).
 */

export function plainWords(html: string): string {
  return html
    .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/li|\/h\d|\/tr|\/div|\/summary|\/legend|\/figcaption)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n[\s]*/g, "\n")
    .trim();
}

/** One question a card body asks: its control's kind, its options, and whether it has a Something else row. */
export type Question = {
  name: string;
  kind: string;
  options: string[];
  writeIn: boolean;
  required: boolean;
};

export function questionFormsOf(html: string): Question[] {
  const found = new Map<string, Question>();
  for (const match of html.matchAll(/<(input|select|textarea)\b([^>]*)>/gi)) {
    const [, tag = "", attributes = ""] = match;
    const name = /\bname="([^"]*)"/i.exec(attributes)?.[1];
    if (!name) continue;
    const type = /\btype="([^"]*)"/i.exec(attributes)?.[1]?.toLowerCase();
    if (type === "hidden" || type === "submit" || type === "button") continue;
    const kind = tag.toLowerCase() === "input" ? (type ?? "text") : tag.toLowerCase();
    const entry = found.get(name) ?? { name, kind, options: [], writeIn: false, required: false };
    const value = /\bvalue="([^"]*)"/i.exec(attributes)?.[1];
    if ((kind === "radio" || kind === "checkbox") && value !== undefined) entry.options.push(value);
    if (/\bdata-inf-write-in\b/i.test(attributes)) entry.writeIn = true;
    if (/\brequired\b/i.test(attributes)) entry.required = true;
    found.set(name, entry);
  }
  for (const match of html.matchAll(/<select\b[^>]*\bname="([^"]*)"[^>]*>([\s\S]*?)<\/select>/gi)) {
    const entry = found.get(match[1] ?? "");
    if (!entry) continue;
    for (const option of (match[2] ?? "").matchAll(/<option\b[^>]*\bvalue="([^"]+)"/gi))
      entry.options.push(option[1] ?? "");
  }
  return [...found.values()];
}

export function questionsOf(html: string): { name: string; kind: string; options: string }[] {
  return questionFormsOf(html).map(({ name, kind, options }) => ({
    name,
    kind,
    options: options.join("|"),
  }));
}
