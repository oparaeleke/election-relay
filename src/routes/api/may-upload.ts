import { createFileRoute } from "@tanstack/react-router";
import { syncSecretOk } from "@/lib/relay/cognito-sync.server";
import { mayUploadForCognito } from "@/lib/relay/payments";

export const Route = createFileRoute("/api/may-upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!syncSecretOk(request.headers.get("x-relay-sync-secret") || "")) {
          return Response.json({ ok: false, error: "The upload check was not signed." }, { status: 401 });
        }
        try {
          const body = await request.json() as { sub?: string };
          return Response.json(await mayUploadForCognito(String(body.sub || "")));
        } catch (error) {
          const message = error instanceof Error ? error.message : "This upload is not allowed.";
          return Response.json({ ok: false, error: message }, { status: 402 });
        }
      },
    },
  },
});
