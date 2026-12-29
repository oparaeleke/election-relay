"use strict";

const crypto = require("crypto");
const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, GetCommand } = require("@aws-sdk/lib-dynamodb");
const { PU_ID, SEGMENT_NAME, DEVICE_PATH, response, claimsOf, header, readJson, insideWard } = require("./common");

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

exports.handler = async (event) => {
  try {
    const claims = claimsOf(event);
    if (!claims) return response(401, { error: "Missing token subject." });

    let body;
    try {
      body = readJson(event);
    } catch (err) {
      return response(400, { error: "Body was not JSON." });
    }

    const deviceId = String(body.deviceId || "").trim();
    const headerId = String(header(event, "x-device-id") || "").trim();
    const objectKey = String(body.objectKey || "").trim();
    const contentType = String(body.contentType || "").trim();
    const pollingUnitId = String(body.pollingUnitId || "").trim();

    if (!deviceId || (headerId && headerId !== deviceId)) {
      return response(400, { error: "deviceId does not match X-Device-Id." });
    }
    if (!DEVICE_PATH.test(deviceId)) return response(400, { error: "deviceId is not a safe path token." });
    if (contentType !== "video/mp2t") return response(400, { error: "contentType must be video/mp2t." });
    if (!SEGMENT_NAME.test(objectKey)) return response(400, { error: "objectKey must look like seg_00000001.ts." });
    if (!PU_ID.test(pollingUnitId)) return response(400, { error: "pollingUnitId must be State/LGA/Ward/PU." });

    const row = await db.send(new GetCommand({
      TableName: process.env.TABLE_NAME,
      Key: { pk: `USER#${claims.sub}`, sk: `DEVICE#${deviceId}` },
    }));
    const item = row.Item;
    if (!item) return response(403, { error: "This phone is not on the device registry." });
    if (item.requestedMode !== "BROADCAST") return response(403, { error: "Only a broadcast phone can upload." });
    if (!insideWard(pollingUnitId, item.targetWardId)) {
      return response(403, { error: "Polling unit is outside the registered ward." });
    }
    const allowed = await deskAllows(String(claims.sub), pollingUnitId);
    if (!allowed.ok) return response(402, { error: allowed.error });

    const key = `segments/${pollingUnitId}/${deviceId}/${objectKey}`;
    const url = presignPut({
      bucket: process.env.BUCKET_NAME,
      region: process.env.AWS_REGION,
      key,
      contentType,
      expiresSeconds: 300,
    });
    return response(200, { url, uploadUrl: url, key });
  } catch (err) {
    console.error("presign failed", err);
    return response(500, { error: "Could not sign the upload." });
  }
};

async function deskAllows(sub, pollingUnitId) {
  const desk = String(process.env.DESK_URL || "").replace(/\/$/, "");
  const secret = process.env.SYNC_SECRET || "";
  if (!desk || !secret) return { ok: true };
  try {
    const response = await fetch(`${desk}/api/may-upload`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-relay-sync-secret": secret },
      body: JSON.stringify({ sub, pollingUnitId }),
    });
    const body = await response.json().catch(() => ({}));
    if (response.ok && body.ok === true) return { ok: true };
    return { ok: false, error: body.error || "The desk refused this upload." };
  } catch (error) {
    console.error("desk check failed", error);
    return { ok: false, error: "The desk could not be reached, so the upload was not signed." };
  }
}

function presignPut({ bucket, region, key, contentType, expiresSeconds }) {
  const accessKey = process.env.AWS_ACCESS_KEY_ID;
  const secret = process.env.AWS_SECRET_ACCESS_KEY;
  const token = process.env.AWS_SESSION_TOKEN;
  if (!accessKey || !secret) throw new Error("Lambda credentials are missing.");

  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const host = `${bucket}.s3.${region}.amazonaws.com`;
  const credential = `${accessKey}/${dateStamp}/${region}/s3/aws4_request`;
  const canonicalUri = `/${key.split("/").map(encodeRfc).join("/")}`;
  const params = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": credential,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expiresSeconds),
    "X-Amz-SignedHeaders": "content-type;host",
  };
  if (token) params["X-Amz-Security-Token"] = token;
  const canonicalQuery = Object.keys(params).sort().map((name) => `${encodeRfc(name)}=${encodeRfc(params[name])}`).join("&");
  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\n`;
  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    "content-type;host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
  const signature = hmac(signingKey(secret, dateStamp, region, "s3"), stringToSign).toString("hex");
  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

function signingKey(secret, dateStamp, region, service) {
  const date = hmac(`AWS4${secret}`, dateStamp);
  const regional = hmac(date, region);
  const scoped = hmac(regional, service);
  return hmac(scoped, "aws4_request");
}

function hmac(key, value) {
  return crypto.createHmac("sha256", key).update(value, "utf8").digest();
}

function sha256(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function encodeRfc(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}
