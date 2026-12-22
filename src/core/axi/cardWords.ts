import { questionForms } from "@shared/cardQuestions";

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

export function questionsOf(html: string): { name: string; kind: string; options: string }[] {
  return questionForms(html).map(({ name, kind, options }) => ({
    name,
    kind,
    options: options.map((option) => option.value).join("|"),
  }));
}
