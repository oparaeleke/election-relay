import { timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { env } from "@/lib/env.server";
import { getSql, type Sql } from "@/lib/db";

const region = () => env("COGNITO_REGION") || "af-south-1";
const poolId = () => env("COGNITO_USER_POOL_ID");
const clientId = () => env("COGNITO_CLIENT_ID");

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function keys() {
  const pool = poolId();
  if (!pool) throw new Error("COGNITO_USER_POOL_ID is not set on the desk.");
  jwks ??= createRemoteJWKSet(new URL(`https://cognito-idp.${region()}.amazonaws.com/${pool}/.well-known/jwks.json`));
  return jwks;
}

export function syncSecretOk(given: string) {
  const expected = env("COGNITO_SYNC_SECRET") || "";
  if (!expected || !given) return false;
  const left = Buffer.from(given);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function identityFromIdToken(token: string) {
  const pool = poolId();
  const client = clientId();
  if (!pool || !client) throw new Error("Cognito is not configured on the desk.");
  const { payload } = await jwtVerify(token, keys(), {
    issuer: `https://cognito-idp.${region()}.amazonaws.com/${pool}`,
    audience: client,
  });
  if (payload.token_use !== "id") throw new Error("Send the Cognito ID token.");
  if (payload.email_verified === false) throw new Error("That Cognito email is not verified.");
  const email = String(payload.email || "").trim().toLowerCase();
  const sub = String(payload.sub || "").trim();
  if (!email || !sub) throw new Error("The Cognito token has no email.");
  return { sub, email, name: String(payload.name || "") };
}

/** Write a confirmed Cognito user onto the matching Neon member, joined by email. */
export async function syncCognitoMember(sql: Sql, input: { sub: string; email: string; name?: string }) {
  const sub = input.sub.trim();
  const email = input.email.trim().toLowerCase();
  const name = (input.name || "").trim();
  if (!/^[0-9a-f-]{8,80}$/i.test(sub)) throw new Error("Cognito sub is not usable.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Cognito email is not usable.");
  const bySub = await sql<{ user_id: string; wallet_kobo: number }>`
    select user_id, wallet_kobo from members where cognito_sub = ${sub} limit 1`;
  const byEmail = await sql<{ user_id: string; wallet_kobo: number; cognito_sub: string }>`
    select user_id, wallet_kobo, cognito_sub from members where lower(email) = ${email} limit 1`;
  const subRow = bySub[0];
  const emailRow = byEmail[0];

  if (subRow && emailRow && subRow.user_id !== emailRow.user_id) {
    const keeper = emailRow.user_id.startsWith("cognito:") ? subRow : emailRow;
    const other = keeper.user_id === emailRow.user_id ? subRow : emailRow;
    const moved = other.user_id.startsWith("cognito:") ? Number(other.wallet_kobo) : 0;
    await sql`update members set cognito_sub = '' where cognito_sub = ${sub}`;
    await sql`update members set cognito_sub = ${sub}, email = ${email},
      display_name = case when display_name = '' then ${name} else display_name end,
      wallet_kobo = wallet_kobo + ${moved}
      where user_id = ${keeper.user_id}`;
    if (moved > 0) {
      await sql`update members set email = '', cognito_sub = '', wallet_kobo = 0 where user_id = ${other.user_id}`;
    }
    return keeper.user_id;
  }

  if (emailRow) {
    if (emailRow.cognito_sub && emailRow.cognito_sub !== sub) {
      throw new Error("That email is already linked to a different Cognito user.");
    }
    await sql`update members set cognito_sub = ${sub},
      display_name = case when display_name = '' then ${name} else display_name end
      where user_id = ${emailRow.user_id}`;
    return emailRow.user_id;
  }

  if (subRow) {
    await sql`update members set email = ${email},
      display_name = case when display_name = '' then ${name} else display_name end
      where user_id = ${subRow.user_id}`;
    return subRow.user_id;
  }

  const userId = `cognito:${sub}`;
  await sql`insert into members (user_id, display_name, role, email, cognito_sub)
    values (${userId}, ${name || email}, 'both', ${email}, ${sub})`;
  return userId;
}

export async function syncFromRequest(request: Request) {
  const secret = request.headers.get("x-relay-sync-secret") || "";
  const body = await request.json().catch(() => ({})) as { sub?: string; email?: string; name?: string; idToken?: string };
  const identity = syncSecretOk(secret)
    ? { sub: String(body.sub || ""), email: String(body.email || ""), name: String(body.name || "") }
    : await identityFromIdToken((request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "") || String(body.idToken || ""));
  const sql = await getSql();
  const userId = await syncCognitoMember(sql, identity);
  return { ok: true as const, userId };
}
