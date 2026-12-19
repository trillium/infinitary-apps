import { viewablePictures } from "@shared/cardPictures";
import { type RefObject, useEffect, useRef } from "react";
import type { FrameController, FramePictureSet } from "../plugins/frames/frameController";

type Body = (number: number) => Promise<FramePictureSet | undefined>;

/** Each drawn card body by its card, so a program's ask of a picture reaches the one shown. */
const bodies = new Map<string, Set<Body>>();

/**
 * The set a card's picture of that number opens with (docs/screens.md, "A
 * picture's number"), filtered as a press on it is; undefined when the card
 * shown has none of that number.
 */
export async function numberedPictures(
  cardId: string,
  number: number,
): Promise<FramePictureSet | undefined> {
  for (const body of bodies.get(cardId) ?? []) {
    const set = await body(number);
    if (set) return set;
  }
  return undefined;
}

/** Answers for this body's pictures while it is mounted; a copy prepared or leaving (`admit`) answers nothing. */
export function useNumberedPictures(
  cardId: string | undefined,
  controller: RefObject<FrameController | null>,
  { admit, drawings }: { admit: (() => boolean) | undefined; drawings: boolean },
): void {
  const latest = useRef({ admit, drawings });
  latest.current = { admit, drawings };
  useEffect(() => {
    if (!cardId) return;
    const body: Body = async (number) => {
      if (latest.current.admit?.() === false) return undefined;
      const set = await controller.current?.pictureSet(number);
      return set && viewablePictures(set.index, set.pictures, latest.current.drawings);
    };
    const kept = bodies.get(cardId) ?? new Set();
    bodies.set(cardId, kept.add(body));
    return () => {
      kept.delete(body);
      if (kept.size === 0 && bodies.get(cardId) === kept) bodies.delete(cardId);
    };
  }, [cardId, controller]);
}
