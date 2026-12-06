import { z } from "zod";

/**
 * Sending a card to the front of the other device (docs/view.md, "Showing a
 * card on the other device"): the contract change a first mate lists when it
 * answers `inf:cards:send-forward`, which a window or a phone offers only
 * while it hears.
 */
export const CARD_SEND_FORWARD = "card-send-forward";

/** Where a card goes: this first mate's computers, or the paired phones and iPads. */
export const sendForwardTargetSchema = z.enum(["computer", "phone"]);
export type SendForwardTarget = z.infer<typeof sendForwardTargetSchema>;

/**
 * Why a card was not sent, as a typed fact each surface words itself:
 * the card is not open (it was answered, closed or never existed), no
 * phone or iPad is paired, or every paired phone is out of reach and none has
 * asked for pushes, so nothing could bring the card to it.
 */
export const sendForwardRefusalSchema = z.enum(["not-open", "no-phone", "out-of-reach"]);
export type SendForwardRefusal = z.infer<typeof sendForwardRefusalSchema>;

/**
 * What `inf:cards:send-forward` answers: how many phones the card went to, by
 * a sealed push or over a connection in reach (zero for a card sent to a
 * computer, whose windows hear the push), or the refusal.
 */
export const sendForwardAnswerSchema = z.union([
  z.strictObject({ phones: z.number().int().nonnegative() }),
  z.strictObject({ refusal: sendForwardRefusalSchema }),
]);
export type SendForwardAnswer = z.infer<typeof sendForwardAnswerSchema>;

/**
 * The push every surface hears when a card is sent: the card, where it goes
 * and where it was sent from. A window or phone on `to` brings the card to
 * the front; the other side ignores it.
 */
export const sentForwardSchema = z.strictObject({
  cardId: z.string().min(1).max(256),
  to: sendForwardTargetSchema,
  from: sendForwardTargetSchema,
});
export type SentForward = z.infer<typeof sentForwardSchema>;
