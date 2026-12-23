import type { CustomApiView } from "@shared/customApi";
import * as m from "@shared/i18n/messages.generated";

/**
 * One local server's starting point in the Custom API form: it fills the name and
 * the address, Chat Completions and no key, then lists the server's models.
 * Every line added while a preset stands starts Free (four zero prices) and kept
 * to Simple work only (docs/custom-api.md, "Presets").
 */
export type CustomApiPreset = {
  id: "ollama" | "llama-cpp" | "mlx";
  /** The name and the button's words. */
  name: () => string;
  address: string;
  protocol: CustomApiView["protocol"];
  /** Said beside the address when its port is not the only one servers use. */
  addressNote?: () => string;
  /** Said when the server's own list and properties state no window size. */
  sizesNote?: () => string;
};

export const CUSTOM_API_PRESETS: readonly CustomApiPreset[] = [
  {
    id: "ollama",
    name: m.accountsCustomApiPresetOllama,
    address: "http://localhost:11434/v1",
    protocol: "openai-completions",
    sizesNote: m.accountsCustomApiPresetSizes,
  },
  {
    id: "llama-cpp",
    name: m.accountsCustomApiPresetLlamaCpp,
    address: "http://localhost:9931/v1",
    protocol: "openai-completions",
    addressNote: m.accountsCustomApiPresetLlamaCppPort,
  },
  {
    id: "mlx",
    name: m.accountsCustomApiPresetMlx,
    address: "http://localhost:8080/v1",
    protocol: "openai-completions",
    sizesNote: m.accountsCustomApiPresetSizes,
  },
];

/** Free: all four prices stated as zero. */
export const FREE_PRICES = { input: "0", output: "0", cacheRead: "0", cacheWrite: "0" } as const;
