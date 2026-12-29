import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { HostCapabilities } from "../host";

type WebViewHandlers = {
  [C in Extract<
    CoreInvokeChannel,
    | "inf:run-web-view:state"
    | "inf:run-web-view:set"
    | "inf:run-web-view:reach"
    | "inf:run-web-view:keyless"
  >]: (...args: InvokeRequest<C>) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/**
 * The web view of the process that runs this first mate, shown and set for the
 * window beside it (docs/web-view.md, "A window beside a command"). Its links
 * hold the run's token, so only that window's program asks (`PROGRAM_ONLY_CHANNELS`,
 * `reach: "home"`); a host that serves no web view refuses.
 */
export function webViewHandlers(host: Pick<HostCapabilities, "webView">): WebViewHandlers {
  const view = () => {
    if (!host.webView) throw new Error("This first mate serves no web view.");
    return host.webView;
  };
  return {
    "inf:run-web-view:state": () => view().state(),
    "inf:run-web-view:set": (on) => view().set(on),
    "inf:run-web-view:reach": (reach) => view().setReach(reach),
    "inf:run-web-view:keyless": (on) => view().setKeyless(on),
  };
}
