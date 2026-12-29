import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { confirmPayment } from "@/lib/relay/payments";

export const Route = createFileRoute("/pay/callback")({
  validateSearch: (search: Record<string, unknown>) => ({
    reference: typeof search.reference === "string" ? search.reference : "",
  }),
  component: Callback,
});

function Callback() {
  const { reference } = Route.useSearch();
  const [message, setMessage] = useState("Confirming the Paystack payment…");

  useEffect(() => {
    if (!reference) {
      setMessage("Paystack did not return a reference.");
      return;
    }
    confirmPayment({ data: { reference } })
      .then(() => {
        setMessage("Payment confirmed. You can return to the desk.");
        window.location.assign("/");
      })
      .catch((error: unknown) => {
        setMessage(error instanceof Error ? error.message : "Payment could not be confirmed.");
      });
  }, [reference]);

  return (
    <main className="grid min-h-screen place-items-center bg-bg px-6 text-fg">
      <p className="max-w-md text-sm">{message}</p>
    </main>
  );
}
