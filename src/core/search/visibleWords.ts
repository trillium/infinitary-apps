/**
 * The words a person reads in a card's body: its text, a figure's labels,
 * captions and drawn text, and the words behind a picture or label. Scripts,
 * styles, templates and hidden fields are never read, so a search finds what
 * the card shows and nothing it only carries.
 */

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "-",
  ndash: "-",
  hellip: "...",
  rsquo: "'",
  lsquo: "'",
  ldquo: '"',
  rdquo: '"',
};

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code =
        name[1]?.toLowerCase() === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isFinite(code) && code > 0 && code < 0x110000
        ? String.fromCodePoint(code)
        : " ";
    }
    return NAMED[name.toLowerCase()] ?? whole;
  });
}

const LABEL_ATTRIBUTES = /\b(?:alt|aria-label|title)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

export function visibleWords(html: string): string {
  const shown = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<input\b[^>]*\btype\s*=\s*["']?hidden\b[^>]*>/gi, " ");
  const labels: string[] = [];
  for (const tag of shown.match(/<[a-z][^>]*>/gi) ?? []) {
    for (const found of tag.matchAll(LABEL_ATTRIBUTES)) labels.push(found[1] ?? found[2] ?? "");
  }
  const text = shown.replace(/<[^>]*>/g, " ");
  return decode(`${text} ${labels.join(" ")}`)
    .replace(/\s+/g, " ")
    .trim();
}
