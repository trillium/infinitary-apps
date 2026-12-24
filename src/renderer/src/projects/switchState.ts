import { useSyncExternalStore } from "react";

/**
 * A settings switch as the core last pushed it, for a switch kept in a row of
 * its own with a get, a set and a push of the whole row (the Cheatsheet panel
 * and Project cards). A row not yet read counts as off, so a panel that waits
 * on it is not registered before the window knows the saved choice.
 */
export type SwitchView<T> = {
  settings: T;
  read: boolean;
  /** Why the row could not be read, in the core's own words; null once a read succeeds. */
  refused: string | null;
};

export type SwitchCalls<T> = {
  /** The row's value before it is read: off. */
  unread: T;
  push: (listener: (setting: T) => void) => () => void;
  get: () => Promise<T>;
  set: (setting: T) => Promise<T>;
};

export function createSwitchState<T>(calls: SwitchCalls<T>) {
  const UNREAD: SwitchView<T> = { settings: calls.unread, read: false, refused: null };
  let current = UNREAD;
  let following = false;
  const listeners = new Set<() => void>();

  const publish = (next: SwitchView<T>) => {
    current = next;
    for (const listener of listeners) listener();
  };
  const apply = (settings: T) => publish({ settings, read: true, refused: null });
  const refuse = (words: string) => {
    if (current.read) return;
    publish({ ...current, refused: words });
  };
  const read = () => {
    if (typeof window === "undefined" || !window.infinitary) return;
    void calls
      .get()
      .then(apply)
      .catch((error: unknown) => refuse(error instanceof Error ? error.message : String(error)));
  };
  const follow = () => {
    if (following || typeof window === "undefined" || !window.infinitary) return;
    following = true;
    calls.push(apply);
    read();
  };
  const subscribe = (listener: () => void) => {
    follow();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const view = () => {
    follow();
    return current;
  };
  return {
    apply,
    view,
    refuse,
    /** A window started again asks once its first mate answers; only a window already following asks. */
    reread: () => {
      if (following) read();
    },
    /** Calls `listener` after each change to the row; returns the stop function. */
    onChange: subscribe,
    use: () => useSyncExternalStore(subscribe, view, view),
    /** The settings write: the core pushes the saved row back to every window. */
    save: async (next: T) => apply(await calls.set(next)),
    /** For tests: back to a window that has read nothing and follows nothing yet. */
    reset: () => {
      following = false;
      publish(UNREAD);
    },
  };
}
