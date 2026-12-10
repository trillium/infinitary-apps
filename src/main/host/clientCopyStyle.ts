import colors from "../../renderer/src/design/tokens/colors.css?raw";
import effects from "../../renderer/src/design/tokens/effects.css?raw";
import spacing from "../../renderer/src/design/tokens/spacing.css?raw";
import typography from "../../renderer/src/design/tokens/typography.css?raw";
import { FRAME_BASE_STYLE } from "../../renderer/src/plugins/frames/frameStylesheet";

/**
 * The app's own look for a client copy page (docs/client-copy.md): its design
 * tokens and the card frame's base style, so a card body draws as it does in
 * the app. The core reads it through `HostCapabilities.clientCopyStyle`
 * because it imports no renderer file.
 */
export function clientCopyStyle(): string {
  return [colors, effects, spacing, typography, FRAME_BASE_STYLE].join("\n");
}
