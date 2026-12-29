import type { AccountView } from "@shared/accounts";
import { ANON_ADDRESS, ANON_HIDDEN, type AnonRule, type AnonRules } from "@shared/fork_anonMask";
import * as m from "@shared/i18n/messages.generated";
import type { PanelSignInName } from "@shared/panelSignIns";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { QuotaProviderView } from "@shared/quota";

/** An account as anon mode reads it, on this computer or one that runs work. */
export type AnonAccount = Pick<
  AccountView,
  "id" | "providerId" | "label" | "identity" | "organization" | "tokenLogin"
>;

/** What the app's own records say about the person, from which anon mode learns what to hide. */
export type AnonSources = {
  /** The Claude sign-ins the home names by place (`QuotaSnapshotView.panelSignInNames`). */
  signInNames: readonly PanelSignInName[];
  /** This computer's accounts, then each computer's that runs work, in Settings' order. */
  accounts: readonly AnonAccount[];
  /** The rows of the latest allowance readings, which carry each account's provider identity. */
  quotaRows: readonly Pick<QuotaProviderView, "accountId" | "accountLabel" | "account">[];
  /** Who each project host says the person is, on any computer. */
  forgeLogins: readonly (string | null)[];
  /** The name and address commits are written as, on any computer. */
  commitIdentities: readonly { name: string; email: string }[];
  /** The account each integration signed in as. */
  integrationAccounts: readonly (string | null)[];
  /** Each computer's name, its own name and the macOS user it runs as. */
  computers: readonly { name: string; ownName?: string | undefined; user?: string | undefined }[];
};

/** The vault's own words for an account it has no name for: no one's. */
const DEFAULT_LABEL = /^(?:Personal|Account #\d+)$/;
/** A computer named for its person, as a Mac names itself: "Sam’s MacBook Pro". */
const OWNED_NAME = /^(.+?)['’]s\s/u;

function isAddress(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());
}

function localPart(address: string): string {
  return address.trim().slice(0, address.trim().indexOf("@"));
}

function placeName(place: number): string {
  return m.accountsPanelPlace({ number: String(place) });
}

/**
 * What anon mode hides and what each shows as (docs/fork_anon-mode.md, "What it
 * hides"). A Claude sign-in takes the name panels and the published views
 * already give it, "Account 2" by its place (`panelSignInNames`), so a
 * screenshot of Settings and one of a panel name an account alike. Every
 * other account takes the next number after them. An account's name, the
 * addresses it signs in with and the part of each before its "@" all show
 * as that account's name. A project host's login, a commit's name and its
 * parts, an integration's account, a computer's user and the person a
 * computer is named for ("Sam’s MacBook Pro") show as `ANON_HIDDEN`, and an
 * address no account has as `ANON_ADDRESS`. The first source to name a word
 * keeps it, so an account's own alias is never replaced by a plainer one.
 */
export function anonRules(sources: AnonSources): AnonRules {
  const addresses = new Map<string, AnonRule>();
  const words = new Map<string, AnonRule>();
  const addAddress = (address: string, as: string) => {
    const key = address.trim().toLowerCase();
    if (key && !addresses.has(key)) addresses.set(key, { find: address.trim(), as });
  };
  const addWord = (word: string | undefined, as: string) => {
    const name = word?.trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (!words.has(key)) words.set(key, { find: name, as });
  };
  const addName = (name: string | undefined | null, as: string, addressAs = as) => {
    const text = name?.trim();
    if (!text) return;
    if (isAddress(text)) {
      addAddress(text, addressAs);
      addWord(localPart(text), as);
    } else addWord(text, as);
  };

  let places = 0;
  for (const { signIn, name } of sources.signInNames) {
    addName(signIn, name);
    places = Math.max(places, Number(/\d+/.exec(name)?.[0] ?? 0));
  }
  const claudeHere = sources.accounts.filter((a) => a.providerId === CLAUDE_PROVIDER_ID);
  places = Math.max(places, new Set(claudeHere.map((a) => a.id)).size);

  const signInsOf = (account: AnonAccount): string[] => {
    const row = sources.quotaRows.filter((r) => r.accountId === account.id);
    return [
      account.label,
      account.identity,
      account.tokenLogin?.login,
      ...row.flatMap((r) => [r.accountLabel, r.account]),
    ].filter((text): text is string => typeof text === "string" && text.trim().length > 0);
  };
  const aliasOf = new Map<string, string>();
  for (const account of sources.accounts) {
    if (aliasOf.has(account.id)) continue;
    const names = signInsOf(account).filter((name) => !DEFAULT_LABEL.test(name.trim()));
    const known = names
      .map((name) => (isAddress(name) ? addresses : words).get(name.trim().toLowerCase())?.as)
      .find((as) => as !== undefined);
    if (known === undefined && names.length === 0) continue;
    const as = known ?? placeName(++places);
    aliasOf.set(account.id, as);
    for (const name of names) addName(name, as);
    if (account.organization) addWord(account.organization, ANON_HIDDEN);
  }
  for (const row of sources.quotaRows) {
    if (row.accountId !== undefined && aliasOf.has(row.accountId)) continue;
    for (const name of [row.accountLabel, row.account]) {
      if (!name || DEFAULT_LABEL.test(name.trim())) continue;
      addName(name, ANON_HIDDEN, ANON_ADDRESS);
    }
  }
  for (const login of sources.forgeLogins) addName(login, ANON_HIDDEN, ANON_ADDRESS);
  for (const identity of sources.commitIdentities) {
    addName(identity.email, ANON_HIDDEN, ANON_ADDRESS);
    addWord(identity.name, ANON_HIDDEN);
    for (const part of identity.name.split(/\s+/)) addWord(part, ANON_HIDDEN);
  }
  for (const account of sources.integrationAccounts) addName(account, ANON_HIDDEN, ANON_ADDRESS);
  for (const computer of sources.computers) {
    addName(computer.user, ANON_HIDDEN, ANON_ADDRESS);
    for (const name of [computer.name, computer.ownName]) {
      const owner = name ? OWNED_NAME.exec(name)?.[1] : undefined;
      addWord(owner, ANON_HIDDEN);
    }
  }
  return { addresses: [...addresses.values()], words: [...words.values()] };
}
