import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const loadSharedPage = createServerFn({ method: "GET" })
  .validator(z.object({
    kind: z.enum(["video", "list", "collection"]),
    token: z.string().trim().max(32),
  }))
  .handler(async ({ data }) => {
    const { loadShared } = await import("@/lib/relay/share.server");
    return loadShared(data.kind, data.token);
  });
