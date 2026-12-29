import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";

const originInput = z.string().trim().max(200).optional();

export const shareVideo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ videoId: z.number().int().positive(), origin: originInput }))
  .handler(async ({ context, data }) => {
    const { mintVideo } = await import("./share.server");
    return mintVideo(context.userId, data.videoId, data.origin || "");
  });

export const shareList = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ listId: z.number().int().positive(), origin: originInput }))
  .handler(async ({ context, data }) => {
    const { mintList } = await import("./share.server");
    return mintList(context.userId, data.listId, data.origin || "");
  });

export const shareCollection = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ collectionId: z.number().int().positive(), origin: originInput }))
  .handler(async ({ context, data }) => {
    const { mintCollection } = await import("./share.server");
    return mintCollection(context.userId, data.collectionId, data.origin || "");
  });

export async function phoneShare(userId: string, action: string, data: Record<string, unknown>) {
  const { mintCollection, mintList, mintVideo } = await import("./share.server");
  const origin = z.string().optional().parse(data.origin);
  if (action === "share-video") return mintVideo(userId, z.number().int().positive().parse(data.videoId), origin || "");
  if (action === "share-list") return mintList(userId, z.number().int().positive().parse(data.listId), origin || "");
  if (action === "share-collection") return mintCollection(userId, z.number().int().positive().parse(data.collectionId), origin || "");
  throw new Error("Unknown share.");
}
