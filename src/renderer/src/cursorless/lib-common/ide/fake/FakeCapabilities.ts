import type { Capabilities, CommandCapabilityMap } from "../types/Capabilities";

export class FakeCapabilities implements Capabilities {
  commands: CommandCapabilityMap = {
    clipboardPaste: undefined,
    clipboardCopy: undefined,
    toggleLineComment: undefined,
    indentLine: undefined,
    outdentLine: undefined,
    rename: undefined,
    quickFix: undefined,
    revealDefinition: undefined,
    revealTypeDefinition: undefined,
    showHover: undefined,
    showDebugHover: undefined,
    extractVariable: undefined,
    fold: undefined,
    highlight: { acceptsLocation: true },
    unfold: undefined,
    showReferences: undefined,
    insertLineAfter: undefined,
    gitAccept: undefined,
    gitRevert: undefined,
    gitStage: undefined,
    gitUnstage: undefined,
  };
}
