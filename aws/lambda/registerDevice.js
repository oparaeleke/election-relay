"use strict";

const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, PutCommand } = require("@aws-sdk/lib-dynamodb");
const { WARD_ID, response, claimsOf, header, readJson } = require("./common");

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
    const mode = String(body.requestedMode || "").trim();
    const ward = String(body.targetWardId || "").trim();
    const hardware = String(body.deviceHardware || "unknown").trim().slice(0, 160);
    const email = String(body.userId || claims.email || "").trim().toLowerCase();
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);

    if (!deviceId || deviceId.length > 256) return response(400, { error: "deviceId is missing." });
    if (headerId && headerId !== deviceId) return response(400, { error: "X-Device-Id does not match deviceId." });
    if (mode !== "BROADCAST" && mode !== "RECEIVER") return response(400, { error: "requestedMode must be BROADCAST or RECEIVER." });
    if (!WARD_ID.test(ward)) return response(400, { error: "targetWardId must be State/LGA/Ward." });
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) return response(400, { error: "latitude is missing." });
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) return response(400, { error: "longitude is missing." });

    const pk = `USER#${claims.sub}`;
    const sk = `DEVICE#${deviceId}`;
    if (body.pk && body.pk !== pk) return response(403, { error: "pk does not match the token subject." });
    if (body.sk && body.sk !== sk) return response(403, { error: "sk does not match deviceId." });

    const now = Date.now();
    await db.send(new PutCommand({
      TableName: process.env.TABLE_NAME,
      Item: {
        pk,
        sk,
        userId: email,
        subject: claims.sub,
        deviceId,
        deviceHardware: hardware,
        requestedMode: mode,
        targetWardId: ward,
        latitude,
        longitude,
        registeredAt: now,
      },
    }));

    console.log(`registered ${sk} under ${pk} mode=${mode} ward=${ward}`);
    return response(200, { pk, sk, deviceId, requestedMode: mode, targetWardId: ward, registeredAt: now });
  } catch (err) {
    console.error("register-device failed", err);
    return response(500, { error: "Device registry write failed." });
  }
};
