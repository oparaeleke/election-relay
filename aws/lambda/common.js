"use strict";

const WARD_ID = /^[0-9A-Za-z]{1,12}\/[0-9A-Za-z]{1,12}\/[0-9A-Za-z]{1,12}$/;
const PU_ID = /^[0-9A-Za-z]{1,12}(?:\/[0-9A-Za-z]{1,12}){3}$/;
const DEVICE_PATH = /^[A-Za-z0-9._-]{8,400}$/;
const SEGMENT_NAME = /^seg_\d{1,12}\.ts$/;

function response(statusCode, body) {
  return {
    statusCode,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
    body: JSON.stringify(body),
  };
}

function claimsOf(event) {
  const claims = event.requestContext && event.requestContext.authorizer && event.requestContext.authorizer.jwt
    ? event.requestContext.authorizer.jwt.claims
    : null;
  if (!claims || !claims.sub) return null;
  return claims;
}

function header(event, name) {
  const headers = event.headers || {};
  const wanted = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === wanted) return headers[key];
  }
  return "";
}

function readJson(event) {
  if (!event.body) return {};
  const raw = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  return JSON.parse(raw);
}

function insideWard(pollingUnitId, wardId) {
  return typeof pollingUnitId === "string" && pollingUnitId.startsWith(`${wardId}/`);
}

module.exports = {
  WARD_ID,
  PU_ID,
  SEGMENT_NAME,
  DEVICE_PATH,
  response,
  claimsOf,
  header,
  readJson,
  insideWard,
};
