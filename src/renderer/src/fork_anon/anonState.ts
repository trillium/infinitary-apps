import { anonMasker, NO_ANON_RULES } from "@shared/fork_anonMask";
import { type AnonSources, anonRules } from "./anonNames";

/**
 * Anon mode in this window (docs/fork_anon-mode.md): whether it is on, and the
 * masker built from what the app's own records name. The window's masker
 * (`startWindowAnon`) and each card's and panel's page (`FrameAnon`) read
 * it here and hear each change, so they all show one text alike;
 * `useAnonMode` sets it from the window's look and records.
 */
type Mask = (text: string) => string;

let on = false;
let mask: Mask = anonMasker(NO_ANON_RULES);
let maskKey = "";
const listeners = new Set<() => void>();

export function anonOn(): boolean {
  return on;
}

/** The text as anon mode shows it now, or as written while it is off. */
export function anonMask(text: string): string {
  return on ? mask(text) : text;
}

/** Hears anon mode turning on or off and the names it hides changing; returns the stop. */
export function onAnonChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function tell(): void {
  for (const listener of [...listeners]) listener();
}

/** Learns the names to hide from the app's records; heard only while anon mode is on. */
export function setAnonRules(sources: AnonSources): void {
  const rules = anonRules(sources);
  const key = JSON.stringify(rules);
  if (key === maskKey) return;
  maskKey = key;
  mask = anonMasker(rules);
  if (on) tell();
}

export function setAnonOn(next: boolean): void {
  if (next === on) return;
  on = next;
  tell();
}
