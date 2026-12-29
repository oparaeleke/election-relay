"use strict";

const { S3Client, GetObjectCommand, PutObjectCommand } = require("@aws-sdk/client-s3");
const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, UpdateCommand } = require("@aws-sdk/lib-dynamodb");

const s3 = new S3Client({});
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const WINDOW = 8;
const PRESENCE_TTL_SECONDS = 24 * 60 * 60;

exports.handler = async (event) => {
  const bucket = process.env.BUCKET_NAME;
  const table = process.env.TABLE_NAME;
  const cdn = (process.env.CDN_BASE || "").replace(/\/$/, "");
  const keys = (event.Records || []).map((record) => decodeURIComponent(record.s3.object.key.replace(/\+/g, " ")));

  for (const key of keys) {
    const match = key.match(/^segments\/(.+)\/([^/]+)\/(seg_\d+\.ts)$/);
    if (!match) {
      console.error("ignored key", key);
      continue;
    }
    const pollingUnitId = match[1];
    const deviceId = match[2];
    const segmentUrl = `${cdn}/segments/${pollingUnitId}/${deviceId}/${match[3]}`;
    const playlistKey = `live/${pollingUnitId}/${deviceId}/primary.m3u8`;
    const body = playlist(await read(bucket, playlistKey), segmentUrl);
    await put(bucket, playlistKey, body);
    await touch(table, pollingUnitId, deviceId);
    console.log(`playlist ${pollingUnitId} ${deviceId} + ${match[3]}`);
  }
};

async function touch(table, pollingUnitId, deviceId) {
  const now = Math.floor(Date.now() / 1000);
  await db.send(new UpdateCommand({
    TableName: table,
    Key: { pk: `PU#${pollingUnitId}`, sk: `CAM#${deviceId}` },
    UpdateExpression: "SET deviceId = :deviceId, pollingUnitId = :pollingUnitId, updatedAt = :updatedAt, expiresAt = :expiresAt",
    ExpressionAttributeValues: {
      ":deviceId": deviceId,
      ":pollingUnitId": pollingUnitId,
      ":updatedAt": now,
      ":expiresAt": now + PRESENCE_TTL_SECONDS,
    },
  }));
}

async function read(bucket, key) {
  try {
    const out = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return await out.Body.transformToString();
  } catch (err) {
    const status = err.$metadata && err.$metadata.httpStatusCode;
    if (err.name === "NoSuchKey" || status === 404) return "";
    throw err;
  }
}

function playlist(existing, segmentUrl) {
  const kept = [];
  for (const line of String(existing).split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) kept.push(trimmed);
  }
  if (!kept.includes(segmentUrl)) kept.push(segmentUrl);
  const window = kept.slice(-WINDOW);
  const lines = [
    "#EXTM3U",
    "#EXT-X-VERSION:3",
    "#EXT-X-TARGETDURATION:2",
    `#EXT-X-MEDIA-SEQUENCE:${sequenceOf(window[0])}`,
  ];
  for (const url of window) {
    lines.push("#EXTINF:2.000,");
    lines.push(url);
  }
  lines.push("");
  return lines.join("\n");
}

function sequenceOf(url) {
  const match = String(url).match(/seg_(\d+)/);
  return match ? Number(match[1]) : 0;
}

function put(bucket, key, body) {
  return s3.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentType: "application/vnd.apple.mpegurl",
    CacheControl: "public, max-age=1",
  }));
}
