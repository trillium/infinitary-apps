import { FRAME_MAP_KINDS } from "@shared/plugins/fork_frameMapSketch";
import { type RefObject, useLayoutEffect, useMemo, useState } from "react";

/**
 * The shape of a long list's rows before they are drawn (docs/renderer.md,
 * "The card mini-map"). A list draws only the rows near its box
 * (`useWindowedRows`), so the card mini-map has nothing to read for the rest:
 * it draws a row it has read before as it last stood, and one never drawn as
 * its words say it will stand, until the row itself is drawn and read.
 */

/** The color a guessed shape takes, by what it stands for; the map reads the theme's own (`inkOf`, fork_cardMiniMapRead.ts). */
export type ShapeInk = "strong" | "quiet" | "accent" | "line" | "bubble" | "raised";

const TEXT = FRAME_MAP_KINDS.indexOf("text");
const FILL = FRAME_MAP_KINDS.indexOf("fill");
const EDGE = FRAME_MAP_KINDS.indexOf("edge");
const MEDIA = FRAME_MAP_KINDS.indexOf("media");

/** `[start, top, width, height, kind, ink]`, in px from the row's top at its reading side's edge. */
export type GuessedShape = [number, number, number, number, number, ShapeInk];
export type RowGuess = { height: number; shapes: GuessedShape[] };

/** What a guess is made in: the width rows lay out in, and the two faces' mean letter width per px of size. */
export type GuessRoom = { width: number; ui: number; mono: number };

/** Words as they wrap: `size` and `leading` in px, `letter` the face's mean letter width per px of size. */
export type Face = { size: number; leading: number; letter: number };

/** Scripts drawn one em to a letter, about twice a Latin letter's width. */
const WIDE = /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uffe6]/g;
/** What a wrapped line leaves empty at its end, in letters: half a word. */
const LINE_WASTE = 3;

/** The width of each line `text` wraps to in `room` px, by its letter count: a guess, never a layout. */
export function wrapped(text: string, face: Face, room: number): number[] {
  const letter = face.size * face.letter;
  const fits = Math.max(1, room - LINE_WASTE * letter);
  const lines: number[] = [];
  for (const line of text.split("\n")) {
    const wide = line.match(WIDE)?.length ?? 0;
    let left = (line.length - wide) * letter + wide * face.size;
    if (left <= room) lines.push(left);
    else for (; left > 0; left -= fits) lines.push(Math.min(left, fits));
  }
  return lines;
}

/** One row's shapes as they are laid down, top to bottom. */
export class RowDraft {
  readonly shapes: GuessedShape[] = [];
  /** Where the next part of the row starts. */
  top = 0;

  add(start: number, width: number, height: number, kind: number, ink: ShapeInk, top = this.top) {
    this.shapes.push([start, top, width, height, kind, ink]);
  }

  /** Lines of words from `start`, and moves past them. */
  words(lines: readonly number[], face: Face, ink: ShapeInk, start: number): void {
    for (const width of lines) {
      if (width > 0) this.add(start, width, face.leading, TEXT, ink);
      this.top += face.leading;
    }
  }

  fill(start: number, width: number, height: number, ink: ShapeInk) {
    this.add(start, width, height, FILL, ink);
  }
  edge(start: number, width: number, height: number, ink: ShapeInk) {
    this.add(start, width, height, EDGE, ink);
  }
  picture(start: number, width: number, height: number, ink: ShapeInk) {
    this.add(start, width, height, MEDIA, ink);
  }

  done(): RowGuess {
    return { height: this.top, shapes: this.shapes };
  }
}

/** A row as the map last read it: its shapes and names from its own top, and the look they were read in. */
export type KeptRow = {
  look: string;
  /** `[left, top, width, height, kind, color]`, the color as eight hex digits. */
  shapes: [number, number, number, number, number, string][];
  names: { top: number; level: number; name: string }[];
};

/** What the map reads of a list whose far rows are not drawn. */
export type ListedRows = {
  keys: readonly string[];
  /** The rows drawn, `start` up to but not including `end`. */
  start: number;
  end: number;
  gap: number;
  /** Each row's measured height by its key; a row with none stands at its guess. */
  measured: ReadonlyMap<string, number>;
  guess: (key: string) => RowGuess | null;
};

const listed = new WeakMap<Element, ListedRows>();

/** The rows of `list`, while a card that lists its rows draws it. */
export const rowsListedIn = (list: Element | null): ListedRows | undefined =>
  list ? listed.get(list) : undefined;

/** Lends the map the rows `list` stands for, each time they are drawn. */
export function useListedRows(list: RefObject<HTMLElement | null>, rows: ListedRows): void {
  useLayoutEffect(() => {
    if (list.current) listed.set(list.current, rows);
  });
}

/**
 * The rows read so far of the list that measures into `measured`, which the
 * conversation keeps with its visit: coming back to it finds them again.
 */
const keptByList = new WeakMap<ReadonlyMap<string, number>, Map<string, KeptRow>>();

export function keptRowsOf(rows: ListedRows): Map<string, KeptRow> {
  let kept = keptByList.get(rows.measured);
  if (!kept) {
    kept = new Map();
    keptByList.set(rows.measured, kept);
  }
  // Rows the list let go of, such as another project's rounds, are let go here too.
  if (kept.size > rows.keys.length * 2) {
    const held = new Set(rows.keys);
    for (const key of [...kept.keys()]) if (!held.has(key)) kept.delete(key);
  }
  return kept;
}

const SAMPLE = "The quick brown fox jumps over the lazy dog, then reads the whole page once more.";
let paint: CanvasRenderingContext2D | null | undefined;

/** A face's mean letter width per px of size, measured once it is in. */
function letterOf(family: string): number {
  if (paint === undefined) paint = document.createElement("canvas").getContext("2d");
  if (!paint) return 0.5;
  paint.font = `100px ${family}`;
  return paint.measureText(SAMPLE).width / SAMPLE.length / 100 || 0.5;
}

/**
 * The guesses for a list's rows, each made once from its own record: `row`
 * names the record a key stands for, whose identity says whether the guess
 * still holds, and `draw` lays it out. `height` is what the list counts a row
 * at before it is drawn, `least` until the scroller has a width to lay out in.
 */
export function useRowGuesses<Row extends object>(
  scroller: RefObject<HTMLElement | null>,
  least: number,
  row: (key: string) => Row | undefined,
  draw: (row: Row, room: GuessRoom) => RowGuess,
): { guess: (key: string) => RowGuess | null; height: (key: string) => number } {
  const [room, setRoom] = useState<GuessRoom | null>(null);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    let alive = true;
    const read = () => {
      const style = getComputedStyle(node);
      const px = (value: string) => Number.parseFloat(value) || 0;
      const width = node.clientWidth - px(style.paddingLeft) - px(style.paddingRight);
      if (width <= 0) return;
      const face = (name: string) => letterOf(style.getPropertyValue(name) || style.fontFamily);
      const next = { width, ui: face("--font-ui"), mono: face("--font-mono") };
      setRoom((was) =>
        was && was.width === next.width && was.ui === next.ui && was.mono === next.mono
          ? was
          : next,
      );
    };
    read();
    const sizes = new ResizeObserver(read);
    sizes.observe(node);
    // A face that arrives late changes every letter's width.
    void document.fonts.ready.then(() => {
      if (alive) read();
    });
    return () => {
      alive = false;
      sizes.disconnect();
    };
  }, [scroller]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a guess holds for one width and face, so a new room starts over
  const made = useMemo(() => new Map<string, { of: Row; guess: RowGuess }>(), [room, draw]);
  return useMemo(() => {
    const guess = (key: string): RowGuess | null => {
      const of = room && row(key);
      if (!room || !of) return null;
      const known = made.get(key);
      if (known?.of === of) return known.guess;
      const next = draw(of, room);
      made.set(key, { of, guess: next });
      return next;
    };
    return { guess, height: (key) => guess(key)?.height ?? least };
  }, [room, row, draw, made, least]);
}
