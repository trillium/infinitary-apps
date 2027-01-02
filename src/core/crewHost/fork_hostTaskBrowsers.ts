import type { HostedChannel } from "../axi/fork_hostedChannel";
import type { TaskBrowsers } from "../browser/taskBrowsers";
import { ComputerBrowsers, type ComputerBrowsersOptions } from "../helper/browsers";

/**
 * The browsers of the tasks a crew host holds: a computer's that runs work
 * (`ComputerBrowsers`), with what differs where its home is this very computer
 * (docs/helper/fork_crew-host.md).
 */
export type HostTaskBrowsers = {
  computer: ComputerBrowsers;
  /** The task is another process's from now on, which opens its page again. */
  letGo(task: string): void;
  /**
   * Tells each open browser's fact again once it reads otherwise than it was
   * told, as a page's title does when it loads after its address. Nothing says
   * so of itself.
   */
  tellChanged(): void;
};

export async function openHostTaskBrowsers(
  options: ComputerBrowsersOptions,
  channel: HostedChannel,
  /** Where the captain picks a page's file, when that is on another computer. */
  picker: (task: string) => Parameters<TaskBrowsers["captainAt"]>[3],
): Promise<HostTaskBrowsers> {
  /** Each fact as it was last told. */
  const told = new Map<string, string>();
  const telling = new Set<string>();
  const tell: ComputerBrowsersOptions["tell"] = async (name, args) => {
    if (name !== "inf:work:browser") return options.tell(name, args);
    const [{ task, fact }] = args as [{ task: string; fact: unknown }];
    told.set(task, JSON.stringify(fact));
    telling.add(task);
    try {
      return await options.tell(name, args);
    } finally {
      telling.delete(task);
    }
  };
  const computer = await ComputerBrowsers.open({ ...options, tell, beside: channel });
  const { browsers } = computer;
  const captainAt = browsers.captainAt.bind(browsers);
  browsers.captainAt = (task, here, dialogs) => captainAt(task, here, dialogs, picker(task));
  const closeTask = browsers.closeTask.bind(browsers);
  let leaving: string | undefined;
  browsers.closeTask = (task, how) =>
    task === leaving ? browsers.letGo(task) : closeTask(task, how);
  return {
    computer,
    letGo(task) {
      // As its close, which is done within this call, but for the page kept for the next process.
      leaving = task;
      try {
        computer.close(task);
      } finally {
        leaving = undefined;
      }
      browsers.forgetWait(task);
    },
    tellChanged() {
      for (const [task, said] of told) {
        if (!browsers.isOpen(task)) {
          told.delete(task);
          continue;
        }
        const fact = browsers.fact(task) ?? null;
        if (telling.has(task) || JSON.stringify(fact) === said) continue;
        const unstarted = browsers.unstarted(task) ? { unstarted: true as const } : {};
        void tell("inf:work:browser", [{ task, fact, ...unstarted }]).catch(() => undefined);
      }
    },
  };
}
