<<<<<<< ours
import { cardIdParts } from "@shared/cardRefs";
import { OPEN_EXTERNAL_HREF_MAX, splitCardBodyUrls } from "@shared/linkify";
import { useShellStore } from "../app/store";
import { personsClick } from "../hats/doorPress";
import { useCardLinks } from "./cardLinks";
import { useComputerNames } from "./computerNames";
||||||| base
import { splitCardBodyUrls } from "@shared/linkify";
=======
import { splitCardBodyUrls } from "@shared/linkify";
import { usePrivateSites } from "./privateSitesView";
>>>>>>> theirs
import { KeyedText } from "./TaskKey";

const LINK_LOOK = {
  color: "var(--accent)",
  textDecoration: "underline",
  textUnderlineOffset: 2,
  overflowWrap: "anywhere",
} as const;

/**
<<<<<<< ours
 * Words with each card id the computer keeps a card for a link, and every
 * recorded task's key in the rest linked as `KeyedText` links it. A click or
 * Enter, only the captain's own, opens the card as the Conversation's tile
 * does: one on the stage comes forward, one put aside comes back, an ended
 * one opens as a past card. Resting on the link shows the card's title.
 * `from` is the card whose thread the words are in: a past card opened from it
 * returns to it on close, as one opened from a Conversation tile returns there.
||||||| base
 * A card thread's words with each address the safe opener takes a link, and
 * every recorded task's key in the rest linked as `KeyedText` links it
 * (INF-7045's plan, part 2). Addresses come first, so a key inside an
 * address never cuts it short. A click, middle click or Enter - only the
 * captain's own - opens the address in the default browser through the
 * app's opener, never by the window following the link.
=======
 * A card thread's words with each address the safe opener takes a link, and
 * every recorded task's key in the rest linked as `KeyedText` links it
 * (INF-7045's plan, part 2); plain http links only to loopback names and to
 * those the captain's Private sites list covers. Addresses come first, so a key inside an
 * address never cuts it short. A click, middle click or Enter - only the
 * captain's own - opens the address in the default browser through the
 * app's opener, never by the window following the link.
>>>>>>> theirs
 */
<<<<<<< ours
export function CardIdText({ text, from }: { text: string; from?: string | undefined }) {
  const card = useCardLinks(text);
||||||| base
export function LinkedText({ text }: { text: string }) {
=======
export function LinkedText({ text }: { text: string }) {
  const privateSites = usePrivateSites();
>>>>>>> theirs
  let offset = 0;
  return (
    <>
<<<<<<< ours
      {cardIdParts(text, (id) => card(id) !== undefined).map((part) => {
        const at = offset;
        offset += "card" in part ? part.card.length : part.text.length;
        if ("text" in part) return <KeyedText key={at} text={part.text} />;
        const named = card(part.card);
        return (
          <button
            key={at}
            type="button"
            className="inf-card-link"
            data-card-link={part.card}
            title={named?.title}
            onClick={(event) => {
              if (!personsClick(event.nativeEvent)) return;
              useShellStore.getState().openCardFromConversation(part.card, true, from);
            }}
            style={{
              ...LINK_LOOK,
              background: "none",
              border: 0,
              padding: 0,
              font: "inherit",
              cursor: "pointer",
            }}
          >
            {part.card}
          </button>
        );
      })}
    </>
  );
}

/**
 * A card thread's, or the Conversation's, words with each address the safe
 * opener takes a link, then each card id the computer keeps a card for
 * (`CardIdText`), and every recorded task's key in the rest linked as
 * `KeyedText` links it (INF-7045's plan, part 2), and each of the person's
 * computers named with a port, such as `macbook:8300`, linked to its http
 * address. Addresses come first, so
 * an id or a key inside an address never cuts it short. A click or Enter - only the captain's own -
 * opens the address in the default browser through the app's opener, never
 * by the window following the link.
 */
export function LinkedText({ text, from }: { text: string; from?: string | undefined }) {
  const computers = useComputerNames();
  let offset = 0;
  return (
    <>
      {splitCardBodyUrls(text, OPEN_EXTERNAL_HREF_MAX, computers).map((part) => {
||||||| base
      {splitCardBodyUrls(text).map((part) => {
=======
      {splitCardBodyUrls(text, undefined, privateSites).map((part) => {
>>>>>>> theirs
        const at = offset;
        offset += part.value.length;
        if (part.type === "text") return <CardIdText key={at} text={part.value} from={from} />;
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
            // A middle press fires auxclick, never click; left to the browser it would reach the
            // window-open handler, which opens only github.com (#1623).
            onAuxClick={(event) => {
              if (event.button !== 1) return;
              event.preventDefault();
              if (!event.nativeEvent.isTrusted) return;
              void window.infinitary.app.openExternal(href).catch(() => {});
            }}
            style={LINK_LOOK}
          >
            {part.value}
          </a>
        );
      })}
    </>
  );
}
