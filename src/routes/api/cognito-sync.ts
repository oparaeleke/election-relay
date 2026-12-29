import { createFileRoute } from "@tanstack/react-router";
import { syncFromRequest } from "@/lib/relay/cognito-sync.server";

export const Route = createFileRoute("/api/cognito-sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          return Response.json(await syncFromRequest(request));
        } catch (error) {
          const message = error instanceof Error ? error.message : "Cognito could not be synced.";
          return Response.json({ ok: false, error: message }, { status: 400 });
        }
      },
    },
  },
});
