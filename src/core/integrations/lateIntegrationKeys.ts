import type { SecretBroker } from "../secrets/brokers";
import type { SecretsSettings } from "../secrets/settings";
import type { IntegrationKeys } from "./secrets";

/**
 * The home's integration keys before Secrets exists (docs/integrations.md,
 * "Keys"): Secrets is built after the crew it raises cards through, so a
 * sign-in's key and the reporting connection's headers reach it through
 * these keys. A broker registered before then waits, and registers with
 * Secrets once it is attached.
 */
export function lateIntegrationKeys(shown: () => boolean): {
  keys: IntegrationKeys;
  attach: (secrets: SecretsSettings) => void;
} {
  let integrationSecrets: SecretsSettings | undefined;
  const integrationBrokers: SecretBroker[] = [];
  return {
    keys: {
      shown,
      reference: async (label) => integrationSecrets?.reference(label),
      keepHidden: async (input) => integrationSecrets?.keepHidden(input),
      programKeys: async () => integrationSecrets?.programKeys(),
      forgetHidden: async (ref) => (await integrationSecrets?.forgetHidden(ref)) ?? false,
      registerBroker: (broker) => {
        if (integrationSecrets) integrationSecrets.registerBroker(broker);
        else integrationBrokers.push(broker);
      },
      use: async (input) =>
        (await integrationSecrets?.use(input)) ?? { state: "unavailable" as const },
    },
    attach: (secrets) => {
      integrationSecrets = secrets;
      for (const broker of integrationBrokers.splice(0)) secrets.registerBroker(broker);
    },
  };
}
