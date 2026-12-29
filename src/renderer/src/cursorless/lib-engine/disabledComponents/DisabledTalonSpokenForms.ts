import type {
  TalonSpokenForms,
  TalonSpokenFormsPayload,
} from "../../lib-common/index";
import { DisabledCustomSpokenFormsError } from "../../lib-common/index";

export class DisabledTalonSpokenForms implements TalonSpokenForms {
  getSpokenForms(): Promise<TalonSpokenFormsPayload> {
    throw new DisabledCustomSpokenFormsError();
  }

  onDidChange() {
    return {
      dispose: () => {
        // No-op
      },
    };
  }
}
