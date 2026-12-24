import { lineAt, readBody, type ReadMap } from "../../../src/shared/readAloud";

/**
 * The script the phone injects into every frame of a card's page, in a content world of its own
 * (`CardReadScript` in CardWebView.swift): it answers for the card's body frame only. It tells the phone it is there,
 * returns the body's lines when asked and, while the phone is reading, tells which line a tap landed in.
 */
type Reading = { current: ReadMap | undefined; on: boolean };
type Handler = { postMessage(message: unknown): void };
type Bridge = { messageHandlers?: { cardRead?: Handler } };

function install(win: Window & { infRead?: unknown; webkit?: Bridge }): void {
  if (win === win.top) return;
  const handler = win.webkit?.messageHandlers?.cardRead;
  const state: Reading = { current: undefined, on: false };
  win.infRead = {
    lines() {
      state.current = readBody(win.document.body);
      return state.current.lines;
    },
    reading(on: boolean) { state.on = on; },
  };
  // A tap while reading only names its line; it never stops the tap doing what it does without reading.
  win.document.addEventListener("click", (event) => {
    if (!state.on || !state.current || !(event.target instanceof Element)) return;
    const index = lineAt(state.current, event.target);
    if (index >= 0) handler?.postMessage({ jump: index });
  }, true);
  const hello = () => handler?.postMessage({ hello: true });
  if (win.document.readyState === "loading") win.document.addEventListener("DOMContentLoaded", hello);
  else hello();
}

install(window);
