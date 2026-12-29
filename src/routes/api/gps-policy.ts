import { createFileRoute } from "@tanstack/react-router";
import { gpsRequired } from "@/lib/relay/payments";

export const Route = createFileRoute("/api/gps-policy")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const pu = url.searchParams.get("pu")?.trim() ?? "";
        const ward = url.searchParams.get("ward")?.trim() ?? "";
        const state = (pu || ward).split("/")[0] ?? "";
        const gps = await gpsRequired({ pu, ward, state });
        return Response.json({ gps });
      },
    },
  },
});
