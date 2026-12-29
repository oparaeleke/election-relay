"use strict";

const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, QueryCommand } = require("@aws-sdk/lib-dynamodb");
const { PU_ID, header } = require("./common");

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const FRESH_SECONDS = 20;

exports.handler = async (event) => {
  const edge = process.env.EDGE_TOKEN || "";
  if (!edge || header(event, "x-relay-edge") !== edge) {
    return json(403, { pollingUnitId: "", cameras: [] });
  }

  const raw = (event.pathParameters && (event.pathParameters.proxy || event.pathParameters.pu))
    || String(event.rawPath || "").replace(/^\/roster\/?/, "");
  let pollingUnitId = "";
  try {
    pollingUnitId = decodeURIComponent(String(raw)).replace(/^\/+|\/+$/g, "");
  } catch (err) {
    return json(400, { pollingUnitId: "", cameras: [] });
  }
  if (!PU_ID.test(pollingUnitId)) return json(400, { pollingUnitId, cameras: [] });

  const now = Math.floor(Date.now() / 1000);
  const out = await db.send(new QueryCommand({
    TableName: process.env.TABLE_NAME,
    KeyConditionExpression: "pk = :pk AND begins_with(sk, :sk)",
    ExpressionAttributeValues: {
      ":pk": `PU#${pollingUnitId}`,
      ":sk": "CAM#",
      ":fresh": now - FRESH_SECONDS,
    },
    FilterExpression: "updatedAt >= :fresh",
    ProjectionExpression: "deviceId, updatedAt",
  }));
  const cameras = (out.Items || [])
    .map((item) => ({ deviceId: String(item.deviceId || ""), updatedAt: Number(item.updatedAt || 0) }))
    .filter((item) => item.deviceId)
    .sort((a, b) => b.updatedAt - a.updatedAt || a.deviceId.localeCompare(b.deviceId));
  return json(200, { pollingUnitId, cameras });
};

function json(statusCode, body) {
  return {
    statusCode,
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=1",
    },
    body: JSON.stringify(body),
  };
}
