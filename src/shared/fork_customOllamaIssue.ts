import { z } from "zod";

/**
 * Why an Ollama connection's model was refused on its native path, beside a
 * category: `old` an Ollama older than 0.34.2, `window` a model trained for
 * less than 65,536 tokens, `memory` no room in the server's graphics memory
 * for that window, `conflict` an existing alias set up differently.
 */
export const customOllamaIssueSchema = z.enum(["old", "info", "window", "memory", "conflict"]);
export type CustomOllamaIssue = z.infer<typeof customOllamaIssueSchema>;
