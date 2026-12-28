import {
  type CoreInvokeChannel,
  type InvokeChannel,
  type InvokeRequest,
  type InvokeResponse,
  parseInvokeRequest,
} from "@shared/ipc";
import type { IpcMainInvokeEvent, WebContents } from "electron";
import { ipcMain } from "electron";
import { isAppRendererSource, type RendererSourceOptions } from "../security/rendererSource";

/**
 * What follows the requests a press in the window started
 * (docs/interaction-trail.md): `take` names the press whose note came just
 * before a request, read as the request arrives, before anything else can
 * come between; `run` answers the request under that press.
 */
export type InvokeFollower = {
  take(sender: number, channel: string): string | undefined;
  run<T>(id: string, channel: string, work: () => Promise<T> | T): Promise<T>;
};

let follower: InvokeFollower | null = null;

/** Follows every request registered here from now on; null stops following. */
export function followInvokes(next: InvokeFollower | null): void {
  follower = next;
}

function answerFollowed<T>(
  sender: WebContents,
  channel: string,
  answer: () => Promise<T> | T,
): Promise<T> | T {
  const pressed = follower?.take(sender.id, channel);
  return pressed && follower ? follower.run(pressed, channel, answer) : answer();
}

/**
 * IPC discipline (docs/architecture.md section 4): every invoke channel
 * validates the sender frame is our own renderer document and zod-parses the
 * request args before the handler runs. Handlers get typed, validated input.
 */
export function handleInvoke<C extends InvokeChannel>(
  channel: C,
  options: RendererSourceOptions,
  handler: (
    event: IpcMainInvokeEvent,
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>,
): void {
  ipcMain.handle(channel, async (event, ...rawArgs) => {
    if (!isAppRendererSource(event.senderFrame?.url, options)) {
      throw new Error(`Rejected ${channel}: unrecognized sender frame`);
    }
    return answerFollowed(event.sender, channel, () =>
      handler(event, ...parseInvokeRequest(channel, rawArgs)),
    );
  });
}

/**
 * A core-surface channel: Electron IPC carries it, the core answers it. The
 * transport's own job is the sender-frame check; the args stay raw because
 * the dispatcher validates them for whichever transport delivered them.
 */
export function forwardInvoke<C extends CoreInvokeChannel>(
  channel: C,
  options: RendererSourceOptions,
  dispatch: (channel: C, rawArgs: unknown[], sender: WebContents) => Promise<unknown>,
): void {
  ipcMain.handle(channel, async (event, ...rawArgs) => {
    if (!isAppRendererSource(event.senderFrame?.url, options)) {
      throw new Error(`Rejected ${channel}: unrecognized sender frame`);
    }
    return answerFollowed(event.sender, channel, () => dispatch(channel, rawArgs, event.sender));
  });
}
