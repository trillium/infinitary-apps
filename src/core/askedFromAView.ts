import { AsyncLocalStorage } from "node:async_hooks";
import { type FoldedInto16, hasSince16 } from "@shared/contractFeatures";
import type { ContractChangeName } from "./connection/contractChanges";

/**
 * The paired view asking: the paired device it is, when known, and the
 * contract version and changes its hello said.
 */
type Asking = {
  view: string | undefined;
  version: string | undefined;
  changes: readonly string[] | undefined;
};

const asking = new AsyncLocalStorage<Asking>();

/**
 * Runs a paired view's request, so that whatever it opens later on the way,
 * such as a sign-in's page, opens where the person is (docs/view.md, "Pages
 * it would open"), and so that what it changes can name the paired device
 * that asked (docs/secrets.md, "Remote decisions"). `version` and
 * `changes` are the contract and the changes that view's hello said.
 */
export function asAView<T>(
  work: () => T,
  from: { view?: string; version?: string; changes?: readonly string[] } = {},
): T {
  return asking.run(
    { view: from.view || undefined, version: from.version, changes: from.changes },
    work,
  );
}

export function askedFromAView(): boolean {
  return asking.getStore() !== undefined;
}

/**
 * Whether the paired view whose request this work began with has an addition
 * major 16 folded in: it speaks that major, or lists the addition's name.
 */
export function askingViewHas(name: FoldedInto16): boolean {
  const from = asking.getStore();
  return hasSince16(from?.version, from?.changes, name);
}

/**
 * Whether the paired view whose request this work began with listed a named
 * contract change, as `listsChange` reads it. It imports only the name's type:
 * the command processes that load this module have no changes folder to read.
 */
export function askingViewLists(change: ContractChangeName): boolean {
  return asking.getStore()?.changes?.includes(change) ?? false;
}

export function askingView(): string | undefined {
  return asking.getStore()?.view;
}

const askedByWebPage = new AsyncLocalStorage<true>();

/**
 * Runs a web view page's request (docs/web-view.md, "Signing in from a
 * page"). A Claude sign-in asked from a page starts no browser here: the
 * page opens the link it shows from the press. It is not a paired view: it
 * has no device, and nothing else `asAView` changes applies to it. The
 * marker holds only where this program's core answers the page directly.
 */
export function asAWebPage<T>(work: () => T): T {
  return askedByWebPage.run(true, work);
}

export function askedFromAWebPage(): boolean {
  return askedByWebPage.getStore() === true;
}
