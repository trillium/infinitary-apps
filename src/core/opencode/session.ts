import * as m from "@shared/i18n/messages.generated";
import {
  admits,
  LOCAL_MACHINE_ID,
  type ModelSession,
  type SessionFactory,
  type SessionSpec,
} from "../session/session";
import {
  OPENCODE_CONTROL_PROFILE,
  OpenCodeSession,
  type OpenCodeSessionDeps,
} from "./opencodeSession";

export { OPENCODE_CONTROL_PROFILE } from "./opencodeSession";

/**
 * The OpenCode backend's session factory. Crewmates only: no first-mate
 * seat, and no fenced reader, because the program's tools cannot be limited
 * to reading.
 */
export function createOpenCodeSessionFactory(deps: OpenCodeSessionDeps): SessionFactory {
  return {
    backend: "opencode",
    controlProfile: OPENCODE_CONTROL_PROFILE,
    async open(spec: SessionSpec): Promise<ModelSession> {
      if (spec.binding.backend !== "opencode") {
        throw new Error(`The OpenCode backend cannot open a ${spec.binding.backend} session.`);
      }
      if (spec.machine !== LOCAL_MACHINE_ID) {
        throw new Error(`An OpenCode session cannot run on machine ${spec.machine}.`);
      }
      if (!admits(OPENCODE_CONTROL_PROFILE, spec.needs)) {
        throw new Error("An OpenCode session cannot steer the way this session needs.");
      }
      if (spec.fenced) throw new Error(m.accountsOpenCodeNoReader());
      // Project config stays off for every run (`OPENCODE_DISABLE_PROJECT_CONFIG`),
      // so an administrator's skill policy needs no separate refusal.
      return OpenCodeSession.open(spec, deps);
    },
  };
}
