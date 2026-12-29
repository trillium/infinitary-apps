import { addCardScreenStep } from "../cardMigrations";
import type { Migration } from "../migration";

/**
 * The fork's screen step column (`addCardScreenStep` says what it saves, who
 * writes it and how to undo it), a step of its own so it numbers after
 * upstream's steps and moves none of theirs.
 */
export const migration: Migration = addCardScreenStep;
