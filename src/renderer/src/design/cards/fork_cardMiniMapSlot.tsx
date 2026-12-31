import type React from "react";
import { useCallback, useState } from "react";

/**
 * The card mini-map's place in a card (docs/renderer.md, "The card
 * mini-map"). The window lends the map once, as it starts
 * (`lendCardMiniMap`, src/renderer/src/main.tsx), and every card's shell asks
 * for it here with its body: the map decides whether it shows, tells the
 * shell the room it takes at the body's end (`onRoom`), and draws itself
 * beside the body. `drawn` is false on a card the stage prepares, which keeps
 * the room, so its body draws at the width it is shown at, and draws no map.
 */
export type CardMiniMapProps = {
  body: HTMLDivElement;
  drawn: boolean;
  onRoom: (px: number) => void;
};

let lent: React.ComponentType<CardMiniMapProps> | null = null;

export function lendCardMiniMap(map: React.ComponentType<CardMiniMapProps>): void {
  lent = map;
}

/**
 * The body's usual padding at its end, which the map's room adds to (ResponseCard). Where scroll
 * bars take room the body takes their strip out of that padding (`--bar-room`, design/tokens/
 * scrollbars.css), and the padding with the map's room does the same, so the words keep their
 * width beside the map whether or not bars take room.
 */
const BODY_END = 20;

/**
 * The shell's half: a ref for the body that also sets the owner's `bodyRef`,
 * the body's padding at its end while the map takes room, and the map itself,
 * which the shell places right after the card's middle.
 */
export function useCardMiniMap(
  bodyRef: React.Ref<HTMLDivElement> | undefined,
  bare: boolean,
): {
  ref: React.RefCallback<HTMLDivElement>;
  bodyStyle: React.CSSProperties | undefined;
  node: React.ReactNode;
} {
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const [room, setRoom] = useState(0);
  const ref = useCallback(
    (element: HTMLDivElement | null) => {
      setBody(element);
      // The owner's ref may hand back its own release, which runs in place of
      // a call with null (React 19), so it is kept and run with the map's.
      let release: (() => void) | undefined;
      if (typeof bodyRef === "function") {
        const returned = bodyRef(element);
        if (typeof returned === "function") release = returned;
      } else if (bodyRef) {
        bodyRef.current = element;
      }
      return () => {
        setBody(null);
        if (release) release();
        else if (typeof bodyRef === "function") bodyRef(null);
        else if (bodyRef) bodyRef.current = null;
      };
    },
    [bodyRef],
  );
  const MiniMap = lent;
  return {
    ref,
    bodyStyle:
      room > 0
        ? ({
            paddingInlineEnd: `calc(${BODY_END + room}px - var(--bar-room))`,
            "--card-mini-map-room": `${room}px`,
          } as React.CSSProperties)
        : undefined,
    node: MiniMap && body ? <MiniMap body={body} drawn={!bare} onRoom={setRoom} /> : null,
  };
}
