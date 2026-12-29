import { LINE_ENDER_WAIT_MS, matchLineEnder } from "@shared/lineEnders";
import type React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLineEnders } from "../../app/lineEndersState";
import { onDictated } from "./dictated";

export type LineEnderBox = {
  field: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  /** Whose draft the box holds: a box handed another draft forgets its wait. */
  draftKey?: string | undefined;
  /** Recording, or a send under way: nothing starts and a wait ends. */
  blocked: boolean;
  /** Whether a send does anything now, read after the word is gone. */
  canSend: boolean;
  onSend: (() => void) | undefined;
  /** Whether an Enter at the field would send, false inside an open code block. */
  sends: (field: HTMLTextAreaElement) => boolean;
  /** Replaces the field's text as one undoable edit. */
  write: (field: HTMLTextAreaElement, text: string) => void;
};

const boxes = new Set<() => void>();

/**
 * Ends every box's wait, for a message about to be held in another place too:
 * sent from both, it would arrive twice.
 */
export function endLineEnderWaits(): void {
  for (const cancel of boxes) cancel();
}

/** The wait in progress: the text that must still stand when it ends. */
type Armed = {
  value: string;
  through: string;
  /** A paste that became a chip already lost its word, so only the send is left. */
  chip: boolean;
  stop: () => void;
};

/**
 * Sends a message box that ends with a line ender (docs/composer.md, "Line
 * enders"). The box is tinted through `data-line-ender` on the field, set
 * straight on the element: a render here, between the platform's edit and the
 * host's change handler, would put the old text back.
 */
export function useLineEnder(box: LineEnderBox) {
  const { settings } = useLineEnders();
  const now = useRef({ box, settings });
  now.current = { box, settings };

  const armed = useRef<Armed | null>(null);
  /** The ender Escape turned down, which the same text never starts again. */
  const dismissed = useRef<string | null>(null);
  const writing = useRef(false);
  /** The text waiting to be drawn before its send. */
  const toSend = useRef<string | null>(null);
  const [fired, setFired] = useState(0);
  const dictated = useRef<string | null>(null);

  const [controls] = useState(() => {
    const cancel = () => {
      armed.current?.stop();
      armed.current = null;
    };

    const fire = () => {
      const wait = armed.current;
      cancel();
      const { box, settings } = now.current;
      const field = box.field.current;
      if (!wait || !field || field.value !== wait.value || box.blocked) return;
      if (wait.chip) {
        toSend.current = field.value;
      } else {
        const match = matchLineEnder(field.value, settings.words);
        if (!match) return;
        writing.current = true;
        try {
          box.write(field, match.rest);
        } finally {
          writing.current = false;
        }
        toSend.current = match.rest;
      }
      setFired((count) => count + 1);
    };

    const arm = (field: HTMLTextAreaElement, through: string, chip: boolean) => {
      cancel();
      field.setAttribute("data-line-ender", "");
      const onEscape = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || event.isComposing) return;
        dismissed.current = through;
        cancel();
        // This Escape was the wait's: it leaves no card and closes nothing.
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      window.addEventListener("keydown", onEscape, true);
      const timer = window.setTimeout(fire, LINE_ENDER_WAIT_MS);
      armed.current = {
        value: field.value,
        through,
        chip,
        stop: () => {
          window.clearTimeout(timer);
          window.removeEventListener("keydown", onEscape, true);
          field.removeAttribute("data-line-ender");
        },
      };
    };

    /** An edit landed in the box: any wait ends, and one starts if it left an ender last. */
    const edited = (field: HTMLTextAreaElement) => {
      cancel();
      const { box, settings } = now.current;
      if (writing.current) return;
      if (dismissed.current !== null && !field.value.startsWith(dismissed.current))
        dismissed.current = null;
      if (!settings.enabled || box.blocked || !box.sends(field)) return;
      const match = matchLineEnder(field.value, settings.words);
      if (!match || match.through === dismissed.current) return;
      // Words are dictated at the end: an edit earlier in a draft that already
      // ends in one is a correction, not a send.
      if (field.selectionEnd < match.through.length) return;
      arm(field, match.through, false);
    };

    return {
      cancel,
      edited,
      /** Ends the wait by sending now; false when none runs. */
      fireNow: () => {
        if (!armed.current) return false;
        fire();
        return true;
      },
      /**
       * A paste long enough to become a chip: the text to hold instead when
       * it ends in an ender, or null. The caller calls `send` once the chip
       * is held.
       */
      paste: (field: HTMLTextAreaElement, text: string) => {
        cancel();
        const { box, settings } = now.current;
        if (!settings.enabled || box.blocked || !box.sends(field)) return null;
        const match = matchLineEnder(text, settings.words);
        return match && { rest: match.rest, send: () => arm(field, match.through, true) };
      },
    };
  });

  useLayoutEffect(
    () =>
      onDictated((value) => {
        dictated.current = value;
      }),
    [],
  );

  // A draft replaced from outside (sent, recalled, restored, another card's) ends the wait.
  useLayoutEffect(() => {
    if (armed.current && armed.current.value !== box.value) controls.cancel();
    const field = box.field.current;
    if (field && dictated.current === box.value) {
      dictated.current = null;
      controls.edited(field);
    }
  }, [box.value, box.field, controls]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each of these ends the wait by changing
  useEffect(() => {
    controls.cancel();
  }, [box.draftKey, box.blocked, settings, controls]);
  useEffect(() => {
    boxes.add(controls.cancel);
    return () => {
      boxes.delete(controls.cancel);
      controls.cancel();
    };
  }, [controls]);

  // Sends once the host has drawn the text without the word, so a send that
  // reads what was drawn takes the new text.
  useEffect(() => {
    if (fired === 0) return;
    const text = toSend.current;
    toSend.current = null;
    const { box } = now.current;
    if (text !== null && box.field.current?.value === text && box.canSend) box.onSend?.();
  }, [fired]);

  return controls;
}
