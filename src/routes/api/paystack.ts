import { createFileRoute } from "@tanstack/react-router";
import { confirmPaystackWebhook } from "@/lib/relay/paystack.server";

export const Route = createFileRoute("/api/paystack")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const raw = await request.text();
        const signature = request.headers.get("x-paystack-signature") ?? "";
        const ok = await confirmPaystackWebhook(raw, signature);
        return new Response(ok ? "ok" : "rejected", { status: ok ? 200 : 401 });
      },
    },
  },
});
