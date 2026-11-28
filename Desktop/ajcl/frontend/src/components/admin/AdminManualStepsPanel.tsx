import { useState } from "react";
import { Alert } from "@/components/ui/Feedback";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Field";
import { ConfirmDialog } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { http, HttpError } from "@/lib/http";
import { formatNaira } from "@/lib/utils";
import { isFundedPayment } from "@/config/booking";
import type { BookingDTO } from "@/types";

type Action = "payment" | "pickup" | "delivery";

const COPY: Record<Action, { button: string; title: string; done: string; effect: (b: BookingDTO) => string }> = {
  payment: {
    button: "Payment confirmed",
    title: "Confirm the payment?",
    done: "Payment confirmed",
    effect: (b) => `Records ${formatNaira(b.pricing.total)} as paid, counts it in revenue, creates the handover codes, emails the confirmation and assigns a rider, as an online payment would.`,
  },
  pickup: {
    button: "Pickup successful",
    title: "Record a successful pickup?",
    done: "Pickup recorded",
    effect: () => "The package is marked as picked up and on its way, without the rider's handover code. The customer is told.",
  },
  delivery: {
    button: "Delivery completed",
    title: "Record the delivery as completed?",
    done: "Delivery recorded",
    effect: () => "The delivery is marked as complete, without the receiver's handover code. The customer is told. If the pickup was not recorded yet, it is recorded too.",
  },
};

/**
 * For when Paystack is down, or a customer paid by transfer, or a rider's app or code could not be used: the admin can still
 * carry a ride through. Each step goes through the same path the real thing takes, so the rest of the flow continues. Every step
 * needs a written reason, which is kept on the booking.
 */
export function AdminManualStepsPanel({ booking, onChanged }: { booking: BookingDTO; onChanged?: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const [reference, setReference] = useState("");
  const [pending, setPending] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const closed = ["delivered", "cancelled", "returned"].includes(booking.status);
  const funded = isFundedPayment(booking.payment.status);
  const onAccount = booking.payment.status === "on_account";
  if (closed) return null;

  const actions: Action[] = [];
  if (!funded) actions.push("payment");
  if (funded && ["confirmed", "driver_assigned"].includes(booking.status)) actions.push("pickup");
  if (funded && ["confirmed", "driver_assigned", "in_transit"].includes(booking.status)) actions.push("delivery");
  if (actions.length === 0) return null;

  async function run(action: Action) {
    setBusy(true);
    setError(null);
    try {
      const base = `/api/admin/bookings/${encodeURIComponent(booking.bookingReference)}`;
      if (action === "payment") await http.post(`${base}/confirm-payment`, { note: note.trim(), transferReference: reference.trim() || undefined });
      else await http.post(`${base}/manual-step`, { step: action, note: note.trim() });
      toast.success(COPY[action].done);
      setNote("");
      setReference("");
      setPending(null);
      onChanged?.();
    } catch (err) {
      setPending(null);
      setError(err instanceof HttpError ? err.message : "That did not work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Paystack down? Update it by hand"
        description="Confirm a payment, a pickup or a delivery yourself and the booking carries on as normal."
      />
      <CardBody className="space-y-3">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {onAccount ? <Alert tone="info">This order is billed to a partner account, so there is no payment to confirm.</Alert> : null}
        <Input
          label="Why? (kept on the booking)"
          required
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={actions.includes("payment") ? "e.g. Paystack is down, customer paid by transfer" : "e.g. The rider reported it by phone"}
          maxLength={300}
        />
        {actions.includes("payment") ? (
          <Input label="Bank transfer reference" value={reference} onChange={(e) => setReference(e.target.value)} hint="Optional" maxLength={100} containerClassName="max-w-sm" />
        ) : null}
        <div className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <Button
              key={a}
              variant={a === "delivery" ? undefined : "secondary"}
              disabled={note.trim().length < 3 || busy}
              onClick={() => setPending(a)}
            >
              {COPY[a].button}
            </Button>
          ))}
        </div>
        <p className="text-xs text-muted">The reason is required. Every step is recorded with your name.</p>
      </CardBody>

      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        title={pending ? COPY[pending].title : ""}
        confirmLabel="Yes, record it"
        tone="primary"
        loading={busy}
        message={pending ? <p>{COPY[pending].effect(booking)}</p> : null}
        onConfirm={() => pending && run(pending)}
      />
    </Card>
  );
}
