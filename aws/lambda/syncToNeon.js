"use strict";

exports.handler = async (event) => {
  const desk = String(process.env.DESK_URL || "").replace(/\/$/, "");
  const secret = process.env.SYNC_SECRET || "";
  const attrs = (event.request && event.request.userAttributes) || {};
  const email = String(attrs.email || "").toLowerCase();
  const sub = String(attrs.sub || "");
  if (!desk || !secret || !email || !sub) return event;
  try {
    const response = await fetch(`${desk}/api/cognito-sync`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-relay-sync-secret": secret,
      },
      body: JSON.stringify({ sub, email, name: attrs.name || "" }),
    });
    if (!response.ok) console.error("neon sync failed", response.status, await response.text());
  } catch (error) {
    console.error("neon sync failed", error);
  }
  return event;
};
