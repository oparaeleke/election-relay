import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { requireUserId } from "@/lib/auth/verify.server";
import { identityFromIdToken, syncCognitoMember } from "@/lib/relay/cognito-sync.server";
import { readGroupMedia, recordingId, saveGroupMedia } from "@/lib/relay/recordings.server";
import { commitGroupVideo, groupMediaAllowed } from "@/lib/relay/payments";

async function caller(request: Request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (token) {
    const sql = await getSql();
    return syncCognitoMember(sql, await identityFromIdToken(token));
  }
  return requireUserId();
}

export const Route = createFileRoute("/api/group-media")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const id = recordingId(new URL(request.url).searchParams.get("id"));
        if (!id) return new Response("Missing broadcast", { status: 400 });
        try {
          const userId = await caller(request);
          await groupMediaAllowed(userId, Number(id));
        } catch (error) {
          const message = error instanceof Error ? error.message : "Not allowed";
          return new Response(message, { status: 403 });
        }
        const file = await readGroupMedia(id);
        if (!file) return new Response("No picture stored", { status: 404 });
        return new Response(file.bytes, {
          headers: { "content-type": file.type, "cache-control": "private, max-age=60" },
        });
      },
      POST: async ({ request }) => {
        const url = new URL(request.url);
        const id = recordingId(url.searchParams.get("id"));
        if (!id) return new Response("Missing broadcast", { status: 400 });
        try {
          const userId = await caller(request);
          const bytes = new Uint8Array(await request.arrayBuffer());
          if (bytes.byteLength < 1 || bytes.byteLength > 40_000_000) {
            return new Response("The message is empty or over 40 MB. Keep a group video short.", { status: 400 });
          }
          const seconds = Number(url.searchParams.get("seconds") || "0");
          const width = Number(url.searchParams.get("width") || "0");
          const height = Number(url.searchParams.get("height") || "0");
          await commitGroupVideo(userId, Number(id), seconds, width, height, bytes.byteLength);
          await saveGroupMedia(id, bytes, request.headers.get("content-type") || "video/webm");
          return new Response("saved");
        } catch (error) {
          const message = error instanceof Error ? error.message : "The video was not accepted";
          return new Response(message, { status: 400 });
        }
      },
    },
  },
});
