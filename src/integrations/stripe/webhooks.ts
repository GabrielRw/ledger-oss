import type { StripeEvent } from "./types";

/**
 * What to do with a Stripe event (SPEC.md → Integrations → Stripe → Live).
 * Money events name the object whose balance transactions we refetch;
 * subscription events carry the subscription itself.
 */
export type StripeWebhookAction =
  | { kind: "sync_object"; objectId: string }
  | { kind: "sync_invoice"; invoiceId: string }
  | { kind: "sync_subscription" }
  | { kind: "ignore" };

const MONEY_EVENTS = new Set([
  "charge.succeeded",
  "charge.refunded",
  "charge.updated",
  "charge.captured",
  "charge.dispute.created",
  "charge.dispute.closed",
  "charge.dispute.funds_withdrawn",
  "charge.dispute.funds_reinstated",
  "refund.created",
  "refund.updated",
]);

export function planStripeEvent(event: StripeEvent): StripeWebhookAction {
  const obj = event.data?.object ?? {};
  if (MONEY_EVENTS.has(event.type)) {
    // Dispute events carry the dispute; refetch by the charge so refunds and disputes land together.
    if (event.type.startsWith("charge.dispute.")) {
      const charge = typeof obj.charge === "string" ? obj.charge : typeof obj.id === "string" ? obj.id : null;
      return charge ? { kind: "sync_object", objectId: charge } : { kind: "ignore" };
    }
    if (event.type.startsWith("refund.")) {
      const charge = typeof obj.charge === "string" ? obj.charge : typeof obj.id === "string" ? obj.id : null;
      return charge ? { kind: "sync_object", objectId: charge } : { kind: "ignore" };
    }
    return typeof obj.id === "string" ? { kind: "sync_object", objectId: obj.id } : { kind: "ignore" };
  }
  if (event.type === "invoice.paid") {
    // The charge event carried the money; the invoice adds renewal and tax facts.
    return typeof obj.id === "string" ? { kind: "sync_invoice", invoiceId: obj.id } : { kind: "ignore" };
  }
  if (event.type.startsWith("customer.subscription.")) return { kind: "sync_subscription" };
  return { kind: "ignore" };
}
