import { OPEN_EXTERNAL_HREF_MAX, splitCardBodyUrls } from "@shared/linkify";
import { personsClick } from "../hats/doorPress";
import { useComputerNames } from "./computerNames";
import { KeyedText } from "./TaskKey";

/**
 * A card thread's words with each address the safe opener takes a link, and
 * every recorded task's key in the rest linked as `KeyedText` links it
 * (INF-7045's plan, part 2), and each of the person's computers named with
 * a port, such as `macbook:8300`, linked to its http address. Addresses come
 * first, so a key inside an address never cuts it short. A click or Enter -
 * only the captain's own - opens the address in the default browser through
 * the app's opener, never by the window following the link.
 */
export function LinkedText({ text }: { text: string }) {
  const computers = useComputerNames();
  let offset = 0;
  return (
    <>
      {splitCardBodyUrls(text, OPEN_EXTERNAL_HREF_MAX, computers).map((part) => {
        const at = offset;
        offset += part.value.length;
        if (part.type === "text") return <KeyedText key={at} text={part.value} />;
        const href = part.href ?? part.value;
        return (
          <a
            key={at}
            href={href}
            data-thread-address=""
            onClick={(event) => {
              event.preventDefault();
              if (!personsClick(event.nativeEvent)) return;
              void window.infinitary.app.openExternal(href).catch(() => {});
            }}
            style={{
              color: "var(--accent)",
              textDecoration: "underline",
              textUnderlineOffset: 2,
              overflowWrap: "anywhere",
            }}
          >
            {part.value}
          </a>
        );
      })}
    </>
  );
}
