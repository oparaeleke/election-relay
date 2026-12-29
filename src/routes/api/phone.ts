import { createFileRoute } from "@tanstack/react-router";
import { identityFromIdToken, syncCognitoMember } from "@/lib/relay/cognito-sync.server";
import { getSql } from "@/lib/db";
import { phoneCall } from "@/lib/relay/payments";

export const Route = createFileRoute("/api/phone")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
          const identity = await identityFromIdToken(token);
          const sql = await getSql();
          const userId = await syncCognitoMember(sql, identity);
          const body = await request.json().catch(() => ({})) as { action?: string; data?: unknown };
          const action = String(body.action || "");
          return Response.json(await phoneCall(userId, action, body.data ?? {}));
        } catch (error) {
          const message = error instanceof Error ? error.message : "The phone request failed.";
          return Response.json({ ok: false, error: message }, { status: 400 });
        }
      },
    },
  },
});
