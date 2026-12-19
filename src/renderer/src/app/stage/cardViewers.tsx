import { placeKey } from "@shared/cardNotes";
import { isDrawingSource, withDrawingFaces } from "@shared/cardPictures";
import type { FramePicture } from "@shared/plugins/bridge";
import type { FrameTheme } from "@shared/plugins/frameDocument";
import type { CardView } from "@shared/screens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { PictureMark } from "../../cards/annotationBridge";
import { CardPictureViewer } from "../../cards/CardPictureViewer";
import { ExpandedPart } from "../../cards/ExpandedPart";
import type { ExpandRequest } from "../../cards/PrototypeBody";
import { setDemoSounding, stopAnyCardSound } from "../../cards/playingSound";
import { cardFace } from "../../design/cards/drawingFaces";
import { LogReader, type ViewerLog } from "../../design/cards/LogReader";
import type { ViewerDemo } from "../../design/cards/PictureViewer";
import { giveFocusBack } from "../../plugins/frames/frameFocus";

/** What a card asks to open in the picture viewer. */
type Pictures = {
  index: number;
  pictures: FramePicture[];
  /** A demo the viewer plays over its poster, the set's one picture. */
  demo?: ViewerDemo;
  /** A proof log, read in the log reader instead of the viewer; the set has no pictures. */
  log?: ViewerLog;
  /** The card whose body the pictures are in, where a place marked in one joins its notes. */
  cardId?: string | undefined;
  /** The note whose mark the viewer opened at. */
  mark?: PictureMark | undefined;
  /** Which of a program's asks opened it, so another picture replaces the one open. */
  asked?: number;
};

/** An open picture viewer: the card it came from, its set, and where focus returns when it closes. */
type OpenPictures = Omit<Pictures, "cardId"> & {
  cardId: string;
  title: string;
  noteCardId?: string | undefined;
  /** The body frame, a record's Files thumbnail, or what had focus when a program opened it. */
  opener: HTMLElement | null;
};

/** A part open full screen: the card it came from, the part's request, and the frame to return focus to. */
type OpenPart = ExpandRequest & { cardId: string; title: string; opener: HTMLIFrameElement | null };

export type CardViewers = {
  openPart: (open: ExpandRequest, opener: HTMLIFrameElement | null) => void;
  openPictures: (set: Pictures, opener: HTMLElement | null, recordTitle?: string) => void;
  /** What is open over the shown card, as its screen says it. */
  open: CardView["open"];
  close: () => void;
  viewers: ReactNode;
};

/**
 * What the shown card opened over the window: the picture viewer (card
 * pictures, phase 3), the log reader, or a part of its body full screen
 * (docs/card-authoring.md, "A part full screen"). Each belongs to the card
 * that opened it: renderer-only, and gone with that card from the stage.
 */
export function useCardViewers(
  cardId: string | undefined,
  theme: FrameTheme,
  shownTitle: (recordTitle?: string) => string | undefined,
): CardViewers {
  const [viewer, setViewer] = useState<OpenPictures | null>(null);
  const [at, setAt] = useState(0);
  const [expanded, setExpanded] = useState<OpenPart | null>(null);
  const partState = useRef<string | null>(null);
  const viewing = viewer !== null && viewer.cardId === cardId ? viewer : null;
  useEffect(() => {
    if (viewer && viewer.cardId !== cardId) setViewer(null);
  }, [viewer, cardId]);
  const expanding = expanded !== null && expanded.cardId === cardId ? expanded : null;
  useEffect(() => {
    if (expanded && expanded.cardId !== cardId) setExpanded(null);
  }, [expanded, cardId]);

  const openPart: CardViewers["openPart"] = (open, opener) => {
    if (!cardId) return;
    partState.current = open.state;
    setExpanded({ cardId, title: shownTitle() ?? "", ...open, opener });
  };
  const openPictures: CardViewers["openPictures"] = (
    { cardId: noteCardId, ...set },
    opener,
    recordTitle,
  ) => {
    if (!cardId) return;
    const title = shownTitle(recordTitle) ?? "";
    const show = (pictures: FramePicture[]) => {
      setAt(set.index);
      // A program's next picture replaces the one open, and focus still returns where the first found it.
      const back = set.asked !== undefined && viewing ? viewing.opener : opener;
      setViewer({ cardId, title, ...set, pictures, noteCardId, opener: back });
    };
    if (!set.pictures.some((picture) => isDrawingSource(picture.src))) {
      show(set.pictures);
      return;
    }
    // A diagram takes the card's typefaces inside it before it opens (INF-3107).
    void Promise.all(
      set.pictures.map(async (picture) => ({
        ...picture,
        src: await withDrawingFaces(picture.src, cardFace),
      })),
    ).then(show);
  };
  const closePictures = () => {
    setViewer(null);
    if (viewing) giveFocusBack(viewing.opener);
  };
  const closePart = (state: string) => {
    setExpanded(null);
    // The part in the card goes where the copy was, and focus back to it.
    expanding?.handBack(state);
    if (expanding) giveFocusBack(expanding.opener);
  };

  const opened = (): CardView["open"] => {
    if (expanding) return { kind: "part" };
    if (!viewing) return null;
    if (viewing.log) return { kind: "log" };
    if (viewing.demo) return { kind: "recording" };
    const picture = viewing.pictures[at];
    return {
      kind: picture && isDrawingSource(picture.src) ? "diagram" : "picture",
      ...(picture?.number !== undefined && picture.count !== undefined
        ? { number: picture.number, of: picture.count }
        : {}),
    };
  };

  return {
    openPart,
    openPictures,
    open: opened(),
    close: () => {
      if (viewing) closePictures();
      if (expanding) closePart(partState.current ?? expanding.state);
    },
    viewers: (
      <>
        {viewing?.log && (
          <LogReader title={viewing.title} log={viewing.log} onClose={closePictures} />
        )}
        {expanding && (
          <ExpandedPart
            title={expanding.title}
            body={expanding.body}
            index={expanding.index}
            state={expanding.state}
            theme={theme}
            onState={(state) => {
              partState.current = state;
            }}
            onClose={closePart}
          />
        )}
        {viewing && !viewing.log && (
          <CardPictureViewer
            // A note's mark opens the viewer again at its own picture, and so does a program's next ask.
            key={`${viewing.mark ? `${viewing.index}-${placeKey(viewing.mark.note.place)}` : "pictures"}-${viewing.asked ?? 0}`}
            title={viewing.title}
            pictures={viewing.pictures}
            index={viewing.index}
            onIndex={setAt}
            demo={viewing.demo}
            noteCardId={viewing.noteCardId}
            lit={viewing.mark}
            onSound={stopAnyCardSound}
            onSounding={setDemoSounding}
            onClose={closePictures}
          />
        )}
      </>
    ),
  };
}
