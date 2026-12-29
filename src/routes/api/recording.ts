import { createFileRoute } from "@tanstack/react-router";
import { getSql } from "@/lib/db";
import { requireUserId } from "@/lib/auth/verify.server";
import { readRecording, recordingId, saveRecording } from "@/lib/relay/recordings.server";

export const Route = createFileRoute("/api/recording")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const id = recordingId(new URL(request.url).searchParams.get("id"));
        if (!id) return new Response("Missing recording", { status: 400 });
        const file = await readRecording(id);
        if (!file) return new Response("No picture stored for this upload", { status: 404 });
        return new Response(file.bytes, {
          headers: {
            "content-type": file.type,
            "cache-control": "private, max-age=60",
          },
        });
      },
      POST: async ({ request }) => {
        const id = recordingId(new URL(request.url).searchParams.get("id"));
        if (!id) return new Response("Missing recording", { status: 400 });
        const userId = await requireUserId();
        const sql = await getSql();
        const owned = await sql<{ user_id: string }>`select user_id from videos where id = ${Number(id)}`;
        if (!owned[0] || owned[0].user_id !== userId) return new Response("Not your upload", { status: 403 });
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (bytes.byteLength < 1 || bytes.byteLength > 250_000_000) {
          return new Response("The recording is empty or too large", { status: 400 });
        }
        const type = request.headers.get("content-type") || "video/webm";
        await saveRecording(id, bytes, type);
        return new Response("saved");
      },
    },
  },
});
