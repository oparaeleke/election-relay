import { getRequest } from "@tanstack/react-start/server";
import { getSql, type Sql } from "@/lib/db";
import type { SharedClip, SharedList, SharedPage } from "@/lib/relay/share-types";

const tokenPattern = /^[a-z2-9]{12}$/;

function newToken() {
  const alphabet = "abcdefghijkmnopqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

export function requestOrigin() {
  try {
    return new URL(getRequest().url).origin;
  } catch {
    return "";
  }
}

export function safeOrigin(raw: string | undefined) {
  const fallback = requestOrigin();
  try {
    const url = new URL(raw || fallback);
    if (url.protocol !== "http:" && url.protocol !== "https:") return fallback;
    return url.origin;
  } catch {
    return fallback;
  }
}

function clipOf(row: {
  display_name: string;
  polling_unit_id: string;
  camera_id: string;
  quality: string;
  lat: number;
  lng: number;
  started_at: string;
  status: string;
}): SharedClip {
  return {
    name: row.display_name || "Camera",
    pollingUnitId: row.polling_unit_id,
    cameraId: row.camera_id,
    quality: row.quality,
    lat: Number(row.lat),
    lng: Number(row.lng),
    startedAt: row.started_at,
    status: row.status,
  };
}

function describe(clip: SharedClip) {
  return `${clip.quality}p at ${clip.pollingUnitId}, ${clip.startedAt}. Geo ${clip.lat.toFixed(5)}, ${clip.lng.toFixed(5)}. Download the Election Relay app to watch. This page does not play the video.`;
}

async function clipsForLists(sql: Sql, listIds: number[]) {
  const clips: (SharedClip & { listId: number })[] = [];
  for (const listId of listIds) {
    if (clips.length >= 80) break;
    const rows = await sql<{
      display_name: string;
      polling_unit_id: string;
      camera_id: string;
      quality: string;
      lat: number;
      lng: number;
      started_at: string;
      status: string;
    }>`select v.display_name, v.polling_unit_id, v.camera_id, v.quality, v.lat, v.lng, v.started_at::text as started_at, v.status
      from clip_items i
      join videos v on v.id = i.video_id
      where i.list_id = ${listId}
      order by v.started_at asc
      limit 40`;
    for (const row of rows) clips.push({ ...clipOf(row), listId });
  }
  return clips;
}

async function assign(sql: Sql, kind: "video" | "list" | "collection", id: number) {
  if (kind === "video") {
    const current = await sql<{ share_token: string | null }>`select share_token from videos where id = ${id}`;
    if (!current[0]) return null;
    if (current[0].share_token) return current[0].share_token;
    const token = newToken();
    const saved = await sql<{ share_token: string }>`update videos set share_token = ${token} where id = ${id} and share_token is null returning share_token`;
    return saved[0]?.share_token ?? (await sql<{ share_token: string }>`select share_token from videos where id = ${id}`)[0]?.share_token ?? null;
  }
  if (kind === "list") {
    const current = await sql<{ share_token: string | null }>`select share_token from clip_lists where id = ${id}`;
    if (!current[0]) return null;
    if (current[0].share_token) return current[0].share_token;
    const token = newToken();
    const saved = await sql<{ share_token: string }>`update clip_lists set share_token = ${token} where id = ${id} and share_token is null returning share_token`;
    return saved[0]?.share_token ?? (await sql<{ share_token: string }>`select share_token from clip_lists where id = ${id}`)[0]?.share_token ?? null;
  }
  const current = await sql<{ share_token: string | null }>`select share_token from collections where id = ${id}`;
  if (!current[0]) return null;
  if (current[0].share_token) return current[0].share_token;
  const token = newToken();
  const saved = await sql<{ share_token: string }>`update collections set share_token = ${token} where id = ${id} and share_token is null returning share_token`;
  return saved[0]?.share_token ?? (await sql<{ share_token: string }>`select share_token from collections where id = ${id}`)[0]?.share_token ?? null;
}

export async function mintVideo(_userId: string, videoId: number, origin: string) {
  const sql = await getSql();
  const rows = await sql<{ id: number }>`select id from videos where id = ${videoId}`;
  if (!rows[0]) throw new Error("That recording is not in the archive.");
  const token = await assign(sql, "video", videoId);
  if (!token) throw new Error("The link was not created.");
  const base = safeOrigin(origin);
  return { url: `${base}/v/${token}`, token };
}

export async function mintList(userId: string, listId: number, origin: string) {
  const sql = await getSql();
  const rows = await sql<{ id: number }>`select id from clip_lists where id = ${listId} and user_id = ${userId}`;
  if (!rows[0]) throw new Error("That list is not yours.");
  const token = await assign(sql, "list", listId);
  if (!token) throw new Error("The link was not created.");
  const base = safeOrigin(origin);
  return { url: `${base}/l/${token}`, token };
}

export async function mintCollection(userId: string, collectionId: number, origin: string) {
  const sql = await getSql();
  const rows = await sql<{ id: number }>`select id from collections where id = ${collectionId} and user_id = ${userId}`;
  if (!rows[0]) throw new Error("That collection is not yours.");
  const token = await assign(sql, "collection", collectionId);
  if (!token) throw new Error("The link was not created.");
  const base = safeOrigin(origin);
  return { url: `${base}/c/${token}`, token };
}

export async function loadShared(kind: SharedPage["kind"], token: string): Promise<SharedPage | null> {
  if (!tokenPattern.test(token)) return null;
  const sql = await getSql();
  const origin = requestOrigin();
  if (kind === "video") {
    const rows = await sql<{
      display_name: string;
      polling_unit_id: string;
      camera_id: string;
      quality: string;
      lat: number;
      lng: number;
      started_at: string;
      status: string;
    }>`select display_name, polling_unit_id, camera_id, quality, lat, lng, started_at::text as started_at, status
      from videos where share_token = ${token} limit 1`;
    const clip = rows[0] ? clipOf(rows[0]) : null;
    if (!clip) return null;
    return {
      kind,
      title: `${clip.name} · ${clip.pollingUnitId}`,
      description: describe(clip),
      origin,
      path: `/v/${token}`,
      clips: [clip],
      lists: [],
    };
  }
  if (kind === "list") {
    const rows = await sql<{ id: number; title: string }>`select id, title from clip_lists where share_token = ${token} limit 1`;
    const list = rows[0];
    if (!list) return null;
    const clips = await clipsForLists(sql, [list.id]);
    return {
      kind,
      title: list.title,
      description: `${list.title}. ${clips.length} election recording${clips.length === 1 ? "" : "s"}. Download the Election Relay app to watch. This page does not play the video.`,
      origin,
      path: `/l/${token}`,
      clips,
      lists: [{ title: list.title, clips }],
    };
  }
  const rows = await sql<{ id: number; title: string }>`select id, title from collections where share_token = ${token} limit 1`;
  const collection = rows[0];
  if (!collection) return null;
  const lists = await sql<{ id: number; title: string }>`select l.id, l.title
    from collection_lists cl
    join clip_lists l on l.id = cl.list_id
    where cl.collection_id = ${collection.id}
    order by l.id asc`;
  const clips = await clipsForLists(sql, lists.map((list) => list.id));
  const grouped: SharedList[] = lists.map((list) => ({
    title: list.title,
    clips: clips.filter((clip) => clip.listId === list.id),
  }));
  return {
    kind,
    title: collection.title,
    description: `${collection.title}. ${grouped.length} lists. Download the Election Relay app to watch. This page does not play the video.`,
    origin,
    path: `/c/${token}`,
    clips,
    lists: grouped,
  };
}
