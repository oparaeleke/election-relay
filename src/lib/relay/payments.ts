import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, type Sql } from "@/lib/db";
import { PARTY_CODES } from "@/lib/relay/parties";
import { NIGERIAN_BANKS } from "@/lib/relay/banks";
import { higherQuality, qualityFromBitrate, qualityFromFrame, type PictureQuality } from "@/lib/relay/picture";
import { PLANS, ZONES, RESELLER_DISCOUNT, coversPlace, isResellerPlan, planById, zoneOfState, stateOfUnit } from "@/lib/relay/plans";

const ALL_PRIVILEGES = "owner,rates,disputes,staff,locks,notify";

function serverEnv(key: string) {
  const value = process.env[key]?.trim();
  return value || undefined;
}

type Settings = {
  onboarding_kobo: number;
  upload_kobo_per_min: number;
  view_kobo_per_min: number;
  platform_percent: number;
  regional_lock: boolean;
  city_notify: string;
  remote_notify: string;
  upload_multiplier: number;
  view_multiplier: number;
  fx_kobo_per_usd: number;
  daily_ceiling_usd_cents: number;
  settlement_days: number;
  upload_usd_480_micro: number;
  upload_usd_540_micro: number;
  upload_usd_720_micro: number;
  upload_usd_1080_micro: number;
  view_usd_480_micro: number;
  view_usd_540_micro: number;
  view_usd_720_micro: number;
  view_usd_1080_micro: number;
  upload_aws_480_kobo: number;
  upload_aws_540_kobo: number;
  upload_aws_720_kobo: number;
  upload_aws_1080_kobo: number;
  view_aws_480_kobo: number;
  view_aws_540_kobo: number;
  view_aws_720_kobo: number;
  view_aws_1080_kobo: number;
  extension_multiplier: number;
  hierarchy_lock: boolean;
  reseller_min_uses: number;
  reseller_window_days: number;
};

type Member = {
  user_id: string;
  display_name: string;
  role: string;
  ward_id: string;
  polling_unit_id: string;
  area_kind: string;
  party_code: string;
  party_agent: boolean;
  email: string;
  visible: boolean;
  onboarded: boolean;
  wallet_kobo: number;
  plan: string;
  plan_zones: string;
  membership_until: string | null;
};

async function emailOf(sql: Sql, userId: string) {
  const auth = await sql<{ email: string }>`select email from "user" where id = ${userId}`;
  const member = await sql<{ email: string }>`select email from members where user_id = ${userId}`;
  return (auth[0]?.email || member[0]?.email || "").toLowerCase();
}

async function promoteInvite(sql: Sql, userId: string) {
  const email = await emailOf(sql, userId);
  if (!email) return;
  const invites = await sql<{ privileges: string }>`select privileges from staff_invites where email = ${email}`;
  if (!invites[0]) return;
  await sql`insert into staff (user_id, email, privileges) values (${userId}, ${email}, ${invites[0].privileges})
    on conflict (user_id) do update set privileges = excluded.privileges, email = excluded.email`;
  await sql`delete from staff_invites where email = ${email}`;
}

async function ensureStaff(sql: Sql, userId: string) {
  await promoteInvite(sql, userId);
  const count = await sql<{ n: number }>`select count(*)::int as n from staff`;
  if ((count[0]?.n ?? 0) === 0) {
    const email = await emailOf(sql, userId);
    await sql`insert into staff (user_id, email, privileges) values (${userId}, ${email}, ${ALL_PRIVILEGES})
      on conflict (user_id) do nothing`;
  }
}

async function privilegesOf(sql: Sql, userId: string) {
  const rows = await sql<{ privileges: string }>`select privileges from staff where user_id = ${userId}`;
  return (rows[0]?.privileges ?? "").split(",").filter(Boolean);
}

async function requirePrivilege(sql: Sql, userId: string, privilege: string) {
  const priv = await privilegesOf(sql, userId);
  if (!priv.includes("owner") && !priv.includes(privilege)) {
    throw new Error("That control is limited to staff with the right privilege.");
  }
}

const QUALITIES = ["480", "540", "720", "1080"] as const;
type VideoQuality = (typeof QUALITIES)[number];

async function settingsOf(sql: Sql): Promise<Settings> {
  const rows = await sql<Settings>`select onboarding_kobo, upload_kobo_per_min, view_kobo_per_min, platform_percent, regional_lock, city_notify, remote_notify,
      upload_multiplier, view_multiplier, fx_kobo_per_usd, daily_ceiling_usd_cents, settlement_days,
      upload_usd_480_micro, upload_usd_540_micro, upload_usd_720_micro, upload_usd_1080_micro,
      view_usd_480_micro, view_usd_540_micro, view_usd_720_micro, view_usd_1080_micro,
      upload_aws_480_kobo, upload_aws_540_kobo, upload_aws_720_kobo, upload_aws_1080_kobo,
      view_aws_480_kobo, view_aws_540_kobo, view_aws_720_kobo, view_aws_1080_kobo,
      extension_multiplier, hierarchy_lock, reseller_min_uses, reseller_window_days
    from relay_settings where id = 1`;
  const row = rows[0];
  if (!row) throw new Error("Rates are not configured.");
  return {
    onboarding_kobo: Number(row.onboarding_kobo),
    upload_kobo_per_min: Number(row.upload_kobo_per_min),
    view_kobo_per_min: Number(row.view_kobo_per_min),
    platform_percent: Number(row.platform_percent),
    regional_lock: row.regional_lock === true || (row.regional_lock as unknown) === "t" || (row.regional_lock as unknown) === "true",
    city_notify: row.city_notify,
    remote_notify: row.remote_notify,
    upload_multiplier: Number(row.upload_multiplier || 3),
    view_multiplier: Number(row.view_multiplier || 3),
    fx_kobo_per_usd: Number(row.fx_kobo_per_usd || 160000),
    daily_ceiling_usd_cents: Number(row.daily_ceiling_usd_cents || 50000),
    settlement_days: Number(row.settlement_days || 2),
    upload_usd_480_micro: Number(row.upload_usd_480_micro || 325),
    upload_usd_540_micro: Number(row.upload_usd_540_micro || 427),
    upload_usd_720_micro: Number(row.upload_usd_720_micro || 588),
    upload_usd_1080_micro: Number(row.upload_usd_1080_micro || 1095),
    view_usd_480_micro: Number(row.view_usd_480_micro || 578),
    view_usd_540_micro: Number(row.view_usd_540_micro || 1089),
    view_usd_720_micro: Number(row.view_usd_720_micro || 1650),
    view_usd_1080_micro: Number(row.view_usd_1080_micro || 3710),
    upload_aws_480_kobo: Number(row.upload_aws_480_kobo),
    upload_aws_540_kobo: Number(row.upload_aws_540_kobo),
    upload_aws_720_kobo: Number(row.upload_aws_720_kobo),
    upload_aws_1080_kobo: Number(row.upload_aws_1080_kobo),
    view_aws_480_kobo: Number(row.view_aws_480_kobo),
    view_aws_540_kobo: Number(row.view_aws_540_kobo),
    view_aws_720_kobo: Number(row.view_aws_720_kobo),
    view_aws_1080_kobo: Number(row.view_aws_1080_kobo),
    extension_multiplier: Number(row.extension_multiplier || 3),
    hierarchy_lock: row.hierarchy_lock === true || (row.hierarchy_lock as unknown) === "t" || (row.hierarchy_lock as unknown) === "true",
    reseller_min_uses: Number(row.reseller_min_uses || 3),
    reseller_window_days: Number(row.reseller_window_days || 30),
  };
}

function usdMicrosOf(settings: Settings, kind: "upload" | "view", quality: VideoQuality) {
  const table = kind === "upload"
    ? { "480": settings.upload_usd_480_micro, "540": settings.upload_usd_540_micro, "720": settings.upload_usd_720_micro, "1080": settings.upload_usd_1080_micro }
    : { "480": settings.view_usd_480_micro, "540": settings.view_usd_540_micro, "720": settings.view_usd_720_micro, "1080": settings.view_usd_1080_micro };
  return table[quality];
}

function priceOf(settings: Settings, kind: "upload" | "view", quality: VideoQuality) {
  const usdMicros = usdMicrosOf(settings, kind, quality);
  const awsKobo = Math.round((usdMicros * settings.fx_kobo_per_usd) / 1_000_000);
  const multiplier = kind === "upload" ? settings.upload_multiplier : settings.view_multiplier;
  return { awsKobo, multiplier, rateKobo: Math.max(1, awsKobo * multiplier), usdMicros };
}

async function addCogs(sql: Sql, usdMicros: number) {
  if (usdMicros <= 0) return;
  await sql`insert into day_cogs (day, usd_cents, usd_micros) values (current_date, 0, ${usdMicros})
    on conflict (day) do update set usd_micros = day_cogs.usd_micros + ${usdMicros}`;
}

async function assertCeiling(sql: Sql, settings: Settings) {
  const rows = await sql<{ usd_cents: number; usd_micros: number }>`select usd_cents, usd_micros from day_cogs where day = current_date`;
  const spentCents = Number(rows[0]?.usd_cents ?? 0) + Number(rows[0]?.usd_micros ?? 0) / 10_000;
  if (settings.daily_ceiling_usd_cents > 0 && spentCents >= settings.daily_ceiling_usd_cents) {
    throw new Error("New streams are stopped. Today's AWS ceiling has been reached.");
  }
}

async function postWallet(sql: Sql, input: {
  userId: string;
  amountKobo: number;
  direction: "credit" | "debit";
  reason: string;
  key: string;
  settled: boolean;
  cogsUsdMicros?: number;
}) {
  if (input.amountKobo <= 0) {
    const row = await sql<{ wallet_kobo: number }>`select wallet_kobo from members where user_id = ${input.userId}`;
    return { applied: false, walletKobo: Number(row[0]?.wallet_kobo ?? 0) };
  }
  const cogs = input.cogsUsdMicros ?? 0;
  const rows = await sql.query<{ id: number | null; wallet_kobo: number | null }>(
    `with ins as (
      insert into ledger (idempotency_key, user_id, account, direction, amount_kobo, reason, settled, cogs_usd_cents)
      values ($1, $2, 'wallet', $3, $4, $5, $6, 0)
      on conflict (idempotency_key) do nothing
      returning id
    ), upd as (
      update members set wallet_kobo = case when $3 = 'credit' then wallet_kobo + $4 else wallet_kobo - $4 end
      where user_id = $2 and exists (select 1 from ins)
        and ($3 = 'credit' or wallet_kobo >= $4)
      returning wallet_kobo
    ), undone as (
      delete from ledger where id in (select id from ins) and not exists (select 1 from upd)
      returning id
    )
    select (select id from ins) as id, (select wallet_kobo from upd) as wallet_kobo`,
    [input.key, input.userId, input.direction, input.amountKobo, input.reason, input.settled],
  );
  const row = rows[0];
  if (!row?.id) {
    const current = await sql<{ wallet_kobo: number }>`select wallet_kobo from members where user_id = ${input.userId}`;
    return { applied: false, walletKobo: Number(current[0]?.wallet_kobo ?? 0) };
  }
  if (row.wallet_kobo === null || row.wallet_kobo === undefined) {
    throw new Error("The wallet does not have that much.");
  }
  if (cogs > 0) await addCogs(sql, cogs);
  return { applied: true, walletKobo: Number(row.wallet_kobo) };
}

async function settledKobo(sql: Sql, userId: string, days: number) {
  const lines = await sql<{ n: number }>`select count(*)::int as n from ledger where user_id = ${userId} and account = 'wallet'`;
  const wallet = await sql<{ wallet_kobo: number }>`select wallet_kobo from members where user_id = ${userId}`;
  const balance = Number(wallet[0]?.wallet_kobo ?? 0);
  if ((lines[0]?.n ?? 0) === 0) return balance;
  const rows = await sql<{ settled: number }>`select coalesce(sum(
      case
        when direction = 'debit' then -amount_kobo
        when settled or created_at < now() - (${days} || ' days')::interval then amount_kobo
        else 0
      end
    ), 0)::int as settled
    from ledger where user_id = ${userId} and account = 'wallet'`;
  return Math.max(0, Math.min(balance, Number(rows[0]?.settled ?? 0)));
}

async function liabilityKobo(sql: Sql) {
  const wallets = await sql<{ n: number }>`select coalesce(sum(wallet_kobo), 0)::int as n from members`;
  const escrow = await sql<{ n: number }>`select coalesce(sum(amount_kobo), 0)::int as n from sponsorships where status in ('open', 'locked', 'disputed')`;
  return Number(wallets[0]?.n ?? 0) + Number(escrow[0]?.n ?? 0);
}

export async function mayUploadForCognito(sub: string) {
  const sql = await getSql();
  const settings = await settingsOf(sql);
  await assertCeiling(sql, settings);
  const rows = await sql<{ user_id: string; wallet_kobo: number }>`select user_id, wallet_kobo from members where cognito_sub = ${sub} limit 1`;
  if (!rows[0]) throw new Error("This Cognito user is not on the desk.");
  const price = priceOf(settings, "upload", "1080");
  const seconds = secondsFor(Number(rows[0].wallet_kobo), price.rateKobo);
  if (seconds !== null && seconds < 1) throw new Error("The wallet cannot cover another upload.");
  return { ok: true as const, blockSeconds: Math.min(60, seconds ?? 60) };
}

function secondsFor(walletKobo: number, rateKobo: number) {
  if (rateKobo <= 0) return null;
  return Math.floor((walletKobo * 60) / rateKobo);
}

function quotesFor(settings: Settings, walletKobo: number) {
  const kinds = ["upload", "view"] as const;
  const qualities = QUALITIES;
  const quotes: Record<string, { awsKobo: number; multiplier: number; rateKobo: number; seconds: number | null }> = {};
  for (const kind of kinds) {
    for (const quality of qualities) {
      const price = priceOf(settings, kind, quality);
      quotes[`${kind}${quality}`] = { ...price, seconds: secondsFor(walletKobo, price.rateKobo) };
    }
  }
  return quotes;
}

async function ensureMember(sql: Sql, userId: string) {
  await sql`insert into members (user_id) values (${userId}) on conflict (user_id) do nothing`;
  return memberOf(sql, userId);
}

async function memberOf(sql: Sql, userId: string) {
  const rows = await sql<Member>`select user_id, display_name, role, ward_id, polling_unit_id, area_kind, party_code, party_agent, email, visible, onboarded, wallet_kobo, plan, plan_zones, membership_until::text as membership_until from members where user_id = ${userId}`;
  const row = rows[0];
  if (!row) return null;
  return {
    ...row,
    wallet_kobo: Number(row.wallet_kobo),
    visible: row.visible === true || (row.visible as unknown) === "t" || (row.visible as unknown) === "true",
    onboarded: row.onboarded === true || (row.onboarded as unknown) === "t" || (row.onboarded as unknown) === "true",
    party_agent: row.party_agent === true || (row.party_agent as unknown) === "t" || (row.party_agent as unknown) === "true",
    plan: row.plan || "",
    plan_zones: row.plan_zones || "",
    membership_until: row.membership_until,
  };
}

function membershipCurrent(member: Member | null): member is Member {
  if (!member?.onboarded || !member.plan || !member.membership_until) return false;
  return new Date(member.membership_until).getTime() > Date.now();
}

function cleanCode(raw: string) {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

async function resellerPrice(sql: Sql, userId: string, raw: string) {
  const code = cleanCode(raw);
  if (!code) return null;
  if (!/^[A-Z0-9]{4,12}$/.test(code)) throw new Error("A discount code is 4 to 12 letters or numbers.");
  const rows = await sql<{ id: number; user_id: string; code: string; status: string; buyer_percent: number }>`
    select id, user_id, code, status, buyer_percent from reseller_codes where code = ${code}`;
  const row = rows[0];
  if (!row || row.status !== "active") throw new Error("That discount code is not active.");
  if (row.user_id === userId) throw new Error("You cannot use your own reseller code.");
  const owner = await memberOf(sql, row.user_id);
  if (!membershipCurrent(owner) || !isResellerPlan(owner.plan)) throw new Error("That reseller code is no longer backed by a current top-tier membership.");
  const used = await sql<{ ok: number }>`select 1 as ok from reseller_redemptions where code_id = ${row.id} and user_id = ${userId} limit 1`;
  if (used[0]) throw new Error("You have already used that discount code.");
  return { ...row, buyer_percent: clampBuyer(Number(row.buyer_percent)) };
}

function clampBuyer(percent: number) {
  const whole = Math.round(Number(percent));
  if (!Number.isInteger(whole) || whole < 0 || whole > RESELLER_DISCOUNT) {
    throw new Error("The buyer's discount is a whole number from 0 to 25.");
  }
  return whole;
}

function resellerSplit(fullKobo: number, buyerPercent: number) {
  const buyer = clampBuyer(buyerPercent);
  return {
    buyerPercent: buyer,
    ownerPercent: RESELLER_DISCOUNT - buyer,
    payKobo: Math.round(fullKobo * (100 - buyer) / 100),
    ownerKobo: Math.round(fullKobo * (RESELLER_DISCOUNT - buyer) / 100),
  };
}

function wardOf(pollingUnitId: string) {
  const parts = pollingUnitId.split("/");
  return parts.length >= 3 ? parts.slice(0, 3).join("/") : pollingUnitId;
}

async function claimCognitoEmail(sql: Sql, userId: string, email: string) {
  const rows = await sql<{ user_id: string; cognito_sub: string; wallet_kobo: number }>`
    select user_id, cognito_sub, wallet_kobo from members
    where lower(email) = ${email} and cognito_sub <> '' and user_id <> ${userId} limit 1`;
  const other = rows[0];
  if (!other?.cognito_sub) return;
  const mine = await sql<{ cognito_sub: string }>`select cognito_sub from members where user_id = ${userId}`;
  if (mine[0]?.cognito_sub && mine[0].cognito_sub !== other.cognito_sub) return;
  await sql`update members set cognito_sub = '' where user_id = ${other.user_id}`;
  await sql`update members set cognito_sub = ${other.cognito_sub}, wallet_kobo = wallet_kobo + ${Number(other.wallet_kobo)}
    where user_id = ${userId}`;
  if (other.user_id.startsWith("cognito:")) {
    await sql`update members set email = '', wallet_kobo = 0 where user_id = ${other.user_id}`;
  }
}

async function regionLocked(sql: Sql, pollingUnitId: string) {
  const settings = await settingsOf(sql);
  const ward = wardOf(pollingUnitId);
  const state = pollingUnitId.split("/")[0] ?? "";
  const scopes = [`pu:${pollingUnitId}`, `ward:${ward}`, `state:${state}`, "all"];
  for (const scope of scopes) {
    const rows = await sql<{ locked: boolean }>`select locked from lock_overrides where scope = ${scope}`;
    if (rows[0]) return rows[0].locked;
  }
  return settings.regional_lock;
}

async function assertRegion(sql: Sql, member: Member, pollingUnitId: string) {
  if (!(await regionLocked(sql, pollingUnitId))) return;
  if (!member.ward_id || !pollingUnitId.startsWith(`${member.ward_id}/`)) {
    throw new Error("Regional lock is on. This account can only work inside its registered ward.");
  }
}

/** Phones locate the broadcast polling unit by GPS unless a more specific area turns it off. */
export async function gpsRequired(parts: { pu?: string; ward?: string; state?: string }) {
  const sql = await getSql();
  const scopes = [
    parts.pu ? `pu:${parts.pu}` : "",
    parts.ward ? `ward:${parts.ward}` : "",
    parts.state ? `state:${parts.state}` : "",
    "all",
  ].filter(Boolean);
  for (const scope of scopes) {
    const rows = await sql<{ gps_on: boolean }>`select gps_on from gps_overrides where scope = ${scope}`;
    if (!rows[0]) continue;
    const on = rows[0].gps_on;
    return on === true || (on as unknown) === "t" || (on as unknown) === "true";
  }
  return true;
}

function openWindow(startsAt?: string, endsAt?: string) {
  if (!startsAt && !endsAt) {
    return { startsAt: "1970-01-01T00:00:00.000Z", endsAt: "2999-01-01T00:00:00.000Z" };
  }
  if (startsAt && !endsAt) {
    const start = new Date(startsAt);
    if (Number.isNaN(start.getTime())) throw new Error("The start time is not a real date.");
    return { startsAt: start.toISOString(), endsAt: "2999-01-01T00:00:00.000Z" };
  }
  if (!startsAt && endsAt) {
    const end = new Date(endsAt);
    if (Number.isNaN(end.getTime())) throw new Error("The end time is not a real date.");
    return { startsAt: "1970-01-01T00:00:00.000Z", endsAt: end.toISOString() };
  }
  return parseWindow(startsAt, endsAt);
}

function parseWindow(startsAt?: string, endsAt?: string) {
  const start = new Date(startsAt ?? "");
  const end = new Date(endsAt ?? "");
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new Error("The end of the window has to be after the start.");
  }
  return { startsAt: start.toISOString(), endsAt: end.toISOString() };
}

async function paystackConfigured() {
  return Boolean(serverEnv("PAYSTACK_SECRET_KEY"));
}

async function applyPayment(sql: Sql, reference: string, verifiedKobo: number) {
  const rows = await sql<{
    id: number;
    user_id: string;
    purpose: string;
    amount_kobo: number;
    status: string;
    meta: string;
  }>`select id, user_id, purpose, amount_kobo, status, meta from payments where reference = ${reference}`;
  const payment = rows[0];
  if (!payment) throw new Error("Unknown payment reference.");
  if (payment.status === "success") return { already: true, purpose: payment.purpose };
  if (verifiedKobo !== payment.amount_kobo) throw new Error("Paystack amount does not match the charge.");
  const claimed = await sql<{ id: number }>`update payments set status = 'success' where id = ${payment.id} and status = 'pending' returning id`;
  if (!claimed[0]) return { already: true, purpose: payment.purpose };
  const meta = JSON.parse(payment.meta || "{}") as Record<string, string | number>;
  if (payment.purpose === "onboard") {
    const plan = planById(String(meta.plan || "basic"));
    if (!plan) throw new Error("That membership level is not sold.");
    await sql`update members set onboarded = true, plan = ${plan.id}, plan_zones = ${String(meta.zones || "")},
      membership_until = greatest(coalesce(membership_until, now()), now()) + interval '2 years'
      where user_id = ${payment.user_id}`;
    if (Number(meta.codeId)) {
      const ownerKobo = Math.max(0, Math.round(Number(meta.ownerKobo || 0)));
      const buyerPercent = clampBuyer(Number(meta.buyerPercent ?? RESELLER_DISCOUNT));
      const inserted = await sql<{ id: number }>`insert into reseller_redemptions (code_id, user_id, plan, amount_kobo, buyer_percent, owner_kobo)
        values (${Number(meta.codeId)}, ${payment.user_id}, ${plan.id}, ${payment.amount_kobo}, ${buyerPercent}, ${ownerKobo})
        on conflict (code_id, user_id) do nothing
        returning id`;
      if (inserted[0] && ownerKobo > 0 && meta.ownerId) {
        await postWallet(sql, {
          userId: String(meta.ownerId),
          amountKobo: ownerKobo,
          direction: "credit",
          reason: "reseller",
          key: `reseller:${reference}`,
          settled: true,
        });
      }
    }
  } else if (payment.purpose === "wallet") {
    await postWallet(sql, {
      userId: payment.user_id,
      amountKobo: payment.amount_kobo,
      direction: "credit",
      reason: "topup",
      key: `pay:${reference}`,
      settled: false,
    });
  } else if (payment.purpose === "sponsor") {
    const settings = await settingsOf(sql);
    const pu = String(meta.pollingUnitId || "");
    const mode = canonMode(String(meta.mode || ""));
    const credit = mode === "credit" ? payment.amount_kobo : 0;
    await sql`insert into sponsorships (sponsor_id, polling_unit_id, ward_id, mode, amount_kobo, lock_kobo, credit_left_kobo, starts_at, ends_at, platform_percent, group_id, group_name)
      values (${payment.user_id}, ${pu}, ${wardOf(pu)}, ${mode}, ${payment.amount_kobo}, ${Number(meta.lockKobo || 0)}, ${credit}, ${String(meta.startsAt)}, ${String(meta.endsAt)}, ${settings.platform_percent}, ${Number(meta.groupId || 0) || null}, ${String(meta.groupName || "")})`;
    if (mode === "credit") await notifyCredit(sql, pu, payment.amount_kobo, String(meta.startsAt), String(meta.endsAt), Number(meta.groupId || 0));
    else await notifyOffer(sql, pu, payment.amount_kobo, Number(meta.groupId || 0));
    await sql`insert into ledger (idempotency_key, user_id, account, direction, amount_kobo, reason, settled)
      values (${`escrow:${reference}`}, ${payment.user_id}, 'escrow', 'credit', ${payment.amount_kobo}, ${mode}, false)
      on conflict (idempotency_key) do nothing`;
  } else if (payment.purpose === "lock") {
    const id = Number(meta.sponsorshipId);
    const won = await sql<{ id: number }>`update sponsorships set status = 'locked', locked_by = ${payment.user_id}
      where id = ${id} and status = 'open' and mode in ('locked', 'bond') and lock_kobo = ${payment.amount_kobo} returning id`;
    if (!won[0]) {
      await postWallet(sql, {
        userId: payment.user_id,
        amountKobo: payment.amount_kobo,
        direction: "credit",
        reason: "lock-returned",
        key: `lock-return:${reference}`,
        settled: true,
      });
    }
  } else if (payment.purpose === "bond") {
    const pu = String(meta.pollingUnitId || "");
    await sql`insert into bonds (user_id, polling_unit_id, ward_id, amount_kobo, starts_at, ends_at, note)
      values (${payment.user_id}, ${pu}, ${wardOf(pu)}, ${payment.amount_kobo}, ${String(meta.startsAt)}, ${String(meta.endsAt)}, ${String(meta.note || "")})`;
  } else if (payment.purpose === "group") {
    const pu = String(meta.pollingUnitId || "");
    await sql`insert into camera_groups (owner_id, polling_unit_id, title, credit_kobo, pool_kobo)
      values (${payment.user_id}, ${pu}, ${String(meta.title || "Camera group")}, ${Number(meta.creditKobo || 0)}, ${payment.amount_kobo})`;
  }
  return { already: false, purpose: payment.purpose };
}

async function notifyCredit(sql: Sql, pollingUnitId: string, amountKobo: number, startsAt: string, endsAt: string, groupId = 0) {
  const members = await audienceAt(sql, pollingUnitId, groupId);
  const naira = Math.round(amountKobo / 100).toLocaleString("en-NG");
  const reserved = groupId ? " It is reserved for your user group." : "";
  const body = `Free upload credit of ₦${naira} is on ${pollingUnitId} from ${startsAt} to ${endsAt}. Subscribe on Grab a job.${reserved}`;
  for (const member of members) {
    await sql`insert into notifications (user_id, body) values (${member.user_id}, ${body})`;
  }
}

function canonMode(mode: string): "bond" | "credit" | "ginger" {
  if (mode === "bond" || mode === "locked") return "bond";
  if (mode === "credit") return "credit";
  return "ginger";
}

const GROUP_CREATE_KOBO = 300_000;
const GROUP_JOIN_KOBO = 50_000;

function groupKey(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function foldGroupName(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

const GROUP_NAME_TAKEN = "That name is already in use. Change the name.";

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function deriveSecret(secret: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer, iterations: 120_000, hash: "SHA-256" }, key, 256);
  return new Uint8Array(bits);
}

async function hashSecret(secret: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${toHex(salt)}:${toHex(await deriveSecret(secret, salt))}`;
}

async function secretMatches(secret: string, stored: string) {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex || saltHex.length % 2 !== 0) return false;
  const actual = toHex(await deriveSecret(secret, fromHex(saltHex)));
  if (actual.length !== hashHex.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i += 1) diff |= actual.charCodeAt(i) ^ hashHex.charCodeAt(i);
  return diff === 0;
}

async function groupUserIds(sql: Sql, groupId: number) {
  const rows = await sql<{ user_id: string }>`select user_id from user_group_members where group_id = ${groupId}`;
  return new Set(rows.map((row) => row.user_id));
}

async function audienceAt(sql: Sql, pollingUnitId: string, groupId: number) {
  if (!groupId) return sql<{ user_id: string }>`select user_id from members where polling_unit_id = ${pollingUnitId}`;
  return sql<{ user_id: string }>`select m.user_id from members m
    join user_group_members g on g.user_id = m.user_id and g.group_id = ${groupId}
    where m.polling_unit_id = ${pollingUnitId}`;
}

async function myGroups(sql: Sql, userId: string) {
  const rows = await sql<{ id: number; name: string; owner: boolean }>`select g.id, g.name, (g.owner_id = ${userId}) as owner
    from user_groups g
    join user_group_members m on m.group_id = g.id and m.user_id = ${userId}
    order by g.name asc`;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    owner: row.owner === true || (row.owner as unknown) === "t" || (row.owner as unknown) === "true",
  }));
}

async function chargeGroupFee(sql: Sql, userId: string, amountKobo: number, reason: string) {
  const member = await memberOf(sql, userId);
  if (!membershipCurrent(member)) throw new Error("A current 2-year membership is required before a user group.");
  const paid = await postWallet(sql, {
    userId,
    amountKobo,
    direction: "debit",
    reason,
    key: `${reason}:${userId}:${crypto.randomUUID()}`,
    settled: true,
  });
  if (!paid.applied) throw new Error(`The wallet does not have ₦${amountKobo / 100}. Top up, then try again.`);
}

const groupNameInput = z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9][A-Za-z0-9 .'-]*$/, "Use letters, numbers, and spaces in the group name.");
const groupSecretInput = z.string().min(4).max(40);

export const createUserGroup = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ name: groupNameInput, secret: groupSecretInput }))
  .handler(async ({ context, data }) => createGroupFor(context.userId, data.name, data.secret));

export const checkUserGroupName = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ name: z.string().trim().max(40) }))
  .handler(async ({ data }) => ({ taken: await groupNameTaken(data.name) }));

export const joinUserGroup = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ name: groupNameInput, secret: groupSecretInput }))
  .handler(async ({ context, data }) => joinGroupFor(context.userId, data.name, data.secret));

async function groupNameTaken(name: string) {
  const fold = foldGroupName(name);
  if (fold.length < 2) return false;
  const sql = await getSql();
  const rows = await sql<{ id: number }>`select id from user_groups
    where lower(regexp_replace(name, '[^a-zA-Z0-9]+', '', 'g')) = ${fold}
    limit 1`;
  return Boolean(rows[0]);
}

async function createGroupFor(userId: string, name: string, secret: string) {
  const sql = await getSql();
  const key = foldGroupName(name);
  if (key.length < 2) throw new Error("Use letters or numbers in the group name.");
  if (await groupNameTaken(name)) throw new Error(GROUP_NAME_TAKEN);
  await chargeGroupFee(sql, userId, GROUP_CREATE_KOBO, "user-group");
  try {
    const created = await sql<{ id: number }>`insert into user_groups (name, name_key, secret_hash, owner_id)
      values (${name.trim()}, ${key}, ${await hashSecret(secret)}, ${userId}) returning id`;
    const id = created[0]?.id;
    if (!id) throw new Error("The user group was not created.");
    await sql`insert into user_group_members (group_id, user_id) values (${id}, ${userId})`;
    return { id, name: name.trim() };
  } catch (error) {
    await postWallet(sql, {
      userId,
      amountKobo: GROUP_CREATE_KOBO,
      direction: "credit",
      reason: "user-group-returned",
      key: `user-group-returned:${userId}:${crypto.randomUUID()}`,
      settled: true,
    });
    if (error instanceof Error && error.message === GROUP_NAME_TAKEN) throw error;
    if (error instanceof Error && /unique|duplicate/i.test(error.message)) throw new Error(GROUP_NAME_TAKEN);
    throw error;
  }
}

async function joinGroupFor(userId: string, name: string, secret: string) {
  const sql = await getSql();
  const fold = foldGroupName(name);
  const rows = await sql<{ id: number; secret_hash: string }>`select id, secret_hash from user_groups
    where lower(regexp_replace(name, '[^a-zA-Z0-9]+', '', 'g')) = ${fold}
    limit 1`;
  const group = rows[0];
  if (!group || !(await secretMatches(secret, group.secret_hash))) throw new Error("That name or secret word is wrong.");
  const already = await sql<{ user_id: string }>`select user_id from user_group_members where group_id = ${group.id} and user_id = ${userId}`;
  if (already[0]) throw new Error("You are already in that user group.");
  await chargeGroupFee(sql, userId, GROUP_JOIN_KOBO, "user-group-join");
  const inserted = await sql<{ user_id: string }>`insert into user_group_members (group_id, user_id) values (${group.id}, ${userId})
    on conflict do nothing returning user_id`;
  if (!inserted[0]) {
    await postWallet(sql, {
      userId,
      amountKobo: GROUP_JOIN_KOBO,
      direction: "credit",
      reason: "user-group-join-returned",
      key: `user-group-join-returned:${userId}:${crypto.randomUUID()}`,
      settled: true,
    });
    throw new Error("You are already in that user group.");
  }
  return { id: group.id, name: name.trim() };
}

async function assertGroupSeat(sql: Sql, userId: string, groupId: number | null) {
  if (!groupId) return;
  const rows = await sql<{ ok: number }>`select 1 as ok from user_group_members where group_id = ${groupId} and user_id = ${userId} limit 1`;
  if (!rows[0]) throw new Error("That sponsorship is reserved for a user group you have not joined.");
}

const GROUP_TEXT_KOBO = 5_000;
const GROUP_NOTE_KOBO = 500;
const GROUP_PURSE_MIN_KOBO = 10_000;

function koboForSeconds(rateKobo: number, seconds: number) {
  return Math.max(1, Math.round((rateKobo * Math.max(1, seconds)) / 60));
}

async function ownedGroup(sql: Sql, userId: string, groupId: number) {
  const rows = await sql<{ id: number; name: string }>`select id, name from user_groups where id = ${groupId} and owner_id = ${userId}`;
  return rows[0] ?? null;
}

export const suggestUserGroups = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ query: z.string().trim().max(40) }))
  .handler(async ({ data }) => suggestGroups(data.query));

async function suggestGroups(query: string) {
  const key = foldGroupName(query);
  if (key.length < 1) return [];
  const sql = await getSql();
  return sql<{ id: number; name: string }>`select id, name from user_groups
    where lower(regexp_replace(name, '[^a-zA-Z0-9]+', '', 'g')) like ${"%" + key + "%"}
    order by case when lower(regexp_replace(name, '[^a-zA-Z0-9]+', '', 'g')) like ${key + "%"} then 0 else 1 end, length(name), name
    limit 6`;
}

export const listGroupBroadcasts = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => listBroadcastsFor(context.userId));

export const postGroupText = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ groupId: z.number().int().positive(), body: z.string().trim().min(1).max(1000) }))
  .handler(async ({ context, data }) => postTextFor(context.userId, data.groupId, data.body));

export const listGroupNotes = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => listNotesFor(context.userId));

export const postGroupNote = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ groupId: z.number().int().positive(), body: z.string().trim().min(1).max(500) }))
  .handler(async ({ context, data }) => postNoteFor(context.userId, data.groupId, data.body));

export const openGroupVideo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ groupId: z.number().int().positive(), budgetKobo: z.number().int().min(GROUP_PURSE_MIN_KOBO).max(50_000_000) }))
  .handler(async ({ context, data }) => openVideoFor(context.userId, data.groupId, data.budgetKobo));

export const watchGroupBroadcast = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ broadcastId: z.number().int().positive(), seconds: z.number().int().min(1).max(60) }))
  .handler(async ({ context, data }) => watchBroadcastFor(context.userId, data.broadcastId, data.seconds));

export const reclaimGroupPurse = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ broadcastId: z.number().int().positive() }))
  .handler(async ({ context, data }) => reclaimPurseFor(context.userId, data.broadcastId));

async function listBroadcastsFor(userId: string) {
  const sql = await getSql();
  const rows = await sql<{
    id: number;
    group_id: number;
    name: string;
    kind: string;
    body: string;
    quality: string;
    seconds: number;
    budget_kobo: number;
    spent_kobo: number;
    status: string;
    created_at: string;
    mine: boolean;
  }>`select b.id, b.group_id, g.name, b.kind, b.body, b.quality, b.seconds, b.budget_kobo, b.spent_kobo, b.status,
      b.created_at::text as created_at, (b.author_id = ${userId}) as mine
    from group_broadcasts b
    join user_groups g on g.id = b.group_id
    join user_group_members m on m.group_id = b.group_id and m.user_id = ${userId}
    order by b.id desc limit 40`;
  return rows.map((row) => ({
    ...row,
    mine: row.mine === true || (row.mine as unknown) === "t" || (row.mine as unknown) === "true",
  }));
}

async function postTextFor(userId: string, groupId: number, body: string) {
  const sql = await getSql();
  const group = await ownedGroup(sql, userId, groupId);
  if (!group) throw new Error("Only the creator of that user group can broadcast.");
  await chargeGroupFee(sql, userId, GROUP_TEXT_KOBO, "group-text");
  const created = await sql<{ id: number }>`insert into group_broadcasts (group_id, author_id, kind, body)
    values (${groupId}, ${userId}, 'text', ${body}) returning id`;
  const members = await sql<{ user_id: string }>`select user_id from user_group_members where group_id = ${groupId} and user_id <> ${userId}`;
  const note = `${group.name}: ${body.slice(0, 140)}`;
  for (const member of members) {
    await sql`insert into notifications (user_id, body) values (${member.user_id}, ${note})`;
  }
  return { id: created[0]?.id ?? 0 };
}

async function listNotesFor(userId: string) {
  const sql = await getSql();
  return sql<{ id: number; group_id: number; name: string; display_name: string; body: string; created_at: string }>`
    select n.id, n.group_id, g.name, coalesce(mem.display_name, 'Member') as display_name, n.body, n.created_at::text as created_at
    from group_notes n
    join user_groups g on g.id = n.group_id
    join user_group_members mine on mine.group_id = n.group_id and mine.user_id = ${userId}
    left join members mem on mem.user_id = n.user_id
    order by n.id desc limit 60`;
}

async function postNoteFor(userId: string, groupId: number, body: string) {
  const sql = await getSql();
  const seat = await sql<{ name: string }>`select g.name from user_groups g
    join user_group_members m on m.group_id = g.id and m.user_id = ${userId}
    where g.id = ${groupId}`;
  if (!seat[0]) throw new Error("Join that user group before writing on its board.");
  await chargeGroupFee(sql, userId, GROUP_NOTE_KOBO, "group-note");
  const created = await sql<{ id: number }>`insert into group_notes (group_id, user_id, body) values (${groupId}, ${userId}, ${body}) returning id`;
  return { id: created[0]?.id ?? 0 };
}

async function openVideoFor(userId: string, groupId: number, budgetKobo: number) {
  const sql = await getSql();
  const group = await ownedGroup(sql, userId, groupId);
  if (!group) throw new Error("Only the creator of that user group can broadcast.");
  await chargeGroupFee(sql, userId, budgetKobo, "group-video-purse");
  const created = await sql<{ id: number }>`insert into group_broadcasts (group_id, author_id, kind, budget_kobo, status)
    values (${groupId}, ${userId}, 'video', ${budgetKobo}, 'pending') returning id`;
  const id = created[0]?.id;
  if (!id) throw new Error("The video broadcast was not opened.");
  return { id, group: group.name };
}

export async function commitGroupVideo(userId: string, broadcastId: number, seconds: number, width: number, height: number, bytes: number) {
  const sql = await getSql();
  const rows = await sql<{ id: number; author_id: string; group_id: number; status: string; kind: string }>`
    select id, author_id, group_id, status, kind from group_broadcasts where id = ${broadcastId}`;
  const row = rows[0];
  if (!row || row.kind !== "video" || row.author_id !== userId) throw new Error("That video broadcast is not yours.");
  if (row.status === "open") return { already: true };
  if (row.status !== "pending") throw new Error("That video broadcast is closed.");
  const framed = qualityFromFrame(width, height);
  const paced = qualityFromBitrate(bytes, Math.max(1, seconds) * 1000);
  const quality = higherQuality(framed ?? paced ?? "480", paced);
  const settings = await settingsOf(sql);
  const price = priceOf(settings, "upload", quality);
  const charge = koboForSeconds(price.rateKobo, seconds);
  try {
    await chargeGroupFee(sql, userId, charge, "group-video-upload");
  } catch (error) {
    await refundPurse(sql, userId, broadcastId, "group-video-upload-failed");
    throw error;
  }
  await addCogs(sql, Math.round((price.usdMicros * Math.max(1, seconds)) / 60));
  await sql`update group_broadcasts set status = 'open', quality = ${quality}, seconds = ${Math.max(1, Math.round(seconds))}
    where id = ${broadcastId}`;
  const group = await sql<{ name: string }>`select name from user_groups where id = ${row.group_id}`;
  const members = await sql<{ user_id: string }>`select user_id from user_group_members where group_id = ${row.group_id} and user_id <> ${userId}`;
  const note = `${group[0]?.name ?? "Your group"}: a video is ready. Watching it spends the creator's purse, not yours.`;
  for (const member of members) {
    await sql`insert into notifications (user_id, body) values (${member.user_id}, ${note})`;
  }
  return { already: false, quality, chargedKobo: charge };
}

async function refundPurse(sql: Sql, userId: string, broadcastId: number, reason: string) {
  const rows = await sql<{ budget_kobo: number; spent_kobo: number; status: string }>`
    select budget_kobo, spent_kobo, status from group_broadcasts where id = ${broadcastId} and author_id = ${userId}`;
  const row = rows[0];
  if (!row || row.status === "refunded") return 0;
  const left = Math.max(0, Number(row.budget_kobo) - Number(row.spent_kobo));
  await sql`update group_broadcasts set status = 'refunded' where id = ${broadcastId} and status <> 'refunded'`;
  if (left > 0) {
    await postWallet(sql, {
      userId,
      amountKobo: left,
      direction: "credit",
      reason,
      key: `${reason}:${broadcastId}:${crypto.randomUUID()}`,
      settled: true,
    });
  }
  return left;
}

export async function groupMediaAllowed(userId: string, broadcastId: number) {
  const sql = await getSql();
  const rows = await sql<{ status: string; budget_kobo: number; spent_kobo: number }>`
    select b.status, b.budget_kobo, b.spent_kobo
    from group_broadcasts b
    join user_group_members m on m.group_id = b.group_id and m.user_id = ${userId}
    where b.id = ${broadcastId} and b.kind = 'video'`;
  const row = rows[0];
  if (!row || row.status !== "open") throw new Error("That video is not available to this group.");
  if (Number(row.spent_kobo) >= Number(row.budget_kobo)) throw new Error("The creator's delivery purse is empty.");
  return { ok: true as const };
}

async function watchBroadcastFor(userId: string, broadcastId: number, seconds: number) {
  const sql = await getSql();
  const rows = await sql<{ quality: string; budget_kobo: number; spent_kobo: number; status: string }>`
    select b.quality, b.budget_kobo, b.spent_kobo, b.status
    from group_broadcasts b
    join user_group_members m on m.group_id = b.group_id and m.user_id = ${userId}
    where b.id = ${broadcastId} and b.kind = 'video'`;
  const row = rows[0];
  if (!row || row.status !== "open") throw new Error("That video is not available to this group.");
  const settings = await settingsOf(sql);
  const quality = row.quality === "480" || row.quality === "540" || row.quality === "720" || row.quality === "1080" ? row.quality : "720";
  const price = priceOf(settings, "view", quality);
  const cost = koboForSeconds(price.rateKobo, seconds);
  const taken = await sql<{ spent_kobo: number }>`update group_broadcasts
    set spent_kobo = spent_kobo + ${cost}
    where id = ${broadcastId} and status = 'open' and spent_kobo + ${cost} <= budget_kobo
    returning spent_kobo`;
  if (!taken[0]) throw new Error("The creator's delivery purse is empty.");
  await addCogs(sql, Math.round((price.usdMicros * seconds) / 60));
  return { ok: true, spentKobo: Number(taken[0].spent_kobo), costKobo: cost };
}

async function reclaimPurseFor(userId: string, broadcastId: number) {
  const sql = await getSql();
  const left = await refundPurse(sql, userId, broadcastId, "group-purse-returned");
  return { refundKobo: left };
}

function netOfCut(amountKobo: number, platformPercent: number) {
  return Math.floor((amountKobo * (100 - platformPercent)) / 100);
}

async function notifyOffer(sql: Sql, pollingUnitId: string, amountKobo: number, groupId = 0) {
  const settings = await settingsOf(sql);
  const ward = wardOf(pollingUnitId);
  const members = await sql<{ user_id: string; area_kind: string; ward_id: string; polling_unit_id: string }>`
    select user_id, area_kind, ward_id, polling_unit_id from members where onboarded = true`;
  const allowed = groupId ? await groupUserIds(sql, groupId) : null;
  const naira = Math.round(amountKobo / 100).toLocaleString("en-NG");
  const reserved = groupId ? " Reserved for your user group." : "";
  for (const member of members) {
    if (allowed && !allowed.has(member.user_id)) continue;
    const level = member.area_kind === "remote" ? settings.remote_notify : settings.city_notify;
    const match = level === "ward" ? member.ward_id === ward : member.polling_unit_id === pollingUnitId;
    if (!match) continue;
    await sql`insert into notifications (user_id, body) values (${member.user_id}, ${`Sponsorship of ₦${naira} is open at ${pollingUnitId}.${reserved}`})`;
  }
}

async function verifyWithPaystack(reference: string) {
  const secret = serverEnv("PAYSTACK_SECRET_KEY");
  if (!secret) throw new Error("PAYSTACK_SECRET_KEY is not set on the server.");
  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const body = (await response.json()) as {
    status?: boolean;
    data?: { status?: string; amount?: number };
  };
  if (!body.status || body.data?.status !== "success" || typeof body.data.amount !== "number") {
    throw new Error("Paystack has not confirmed this payment.");
  }
  return body.data.amount;
}

export const loadDesk = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await ensureStaff(sql, context.userId);
    const settings = await settingsOf(sql);
    const member = await ensureMember(sql, context.userId);
    const privileges = await privilegesOf(sql, context.userId);
    const grabs = member
      ? await sql<{ pu: number; ward: number }>`select
          coalesce(sum(amount_kobo) filter (where polling_unit_id = ${member.polling_unit_id}), 0)::int as pu,
          coalesce(sum(amount_kobo) filter (where ward_id = ${member.ward_id} and polling_unit_id <> ${member.polling_unit_id}), 0)::int as ward
          from sponsorships where status = 'open' and ends_at > now()`
      : [{ pu: 0, ward: 0 }];
    const subscribers = member?.polling_unit_id
      ? await sql<{ n: number }>`select count(*)::int as n from members where onboarded = true and polling_unit_id = ${member.polling_unit_id}`
      : [{ n: 0 }];
    const notes = await sql<{ id: number; body: string; created_at: string }>`
      select id, body, created_at::text as created_at from notifications where user_id = ${context.userId} order by id desc limit 12`;
    const jobs = member
      ? await sql<{
          id: number;
          polling_unit_id: string;
          mode: string;
          amount_kobo: number;
          lock_kobo: number;
          credit_left_kobo: number;
          ward_id: string;
          starts_at: string;
          ends_at: string;
          status: string;
          subscribed: boolean;
          group_name: string;
        }>`select s.id, s.polling_unit_id, s.ward_id, s.mode, s.amount_kobo, s.lock_kobo, s.credit_left_kobo,
          s.starts_at::text as starts_at, s.ends_at::text as ends_at, s.status,
          (sub.user_id is not null) as subscribed, s.group_name
          from sponsorships s
          left join sponsorship_subs sub on sub.sponsorship_id = s.id and sub.user_id = ${context.userId}
          where s.status in ('open', 'locked') and s.ward_id = ${member.ward_id} and s.ends_at > now()
            and (s.group_id is null or s.group_id in (select group_id from user_group_members where user_id = ${context.userId}))
          order by s.id desc limit 40`
      : [];
    const bonds = await sql<{
      id: number;
      user_id: string;
      display_name: string;
      polling_unit_id: string;
      amount_kobo: number;
      starts_at: string;
      ends_at: string;
      note: string;
    }>`select b.id, b.user_id, coalesce(m.display_name, '') as display_name, b.polling_unit_id, b.amount_kobo,
        b.starts_at::text as starts_at, b.ends_at::text as ends_at, b.note
      from bonds b left join members m on m.user_id = b.user_id
      where b.status = 'held' order by b.id desc limit 40`;
    const groups = await sql<{ id: number; title: string; polling_unit_id: string; credit_kobo: number; pool_kobo: number; owner_id: string }>`
      select id, title, polling_unit_id, credit_kobo, pool_kobo, owner_id from camera_groups order by id desc limit 20`;
    const liveRows = await sql<{ user_id: string; display_name: string; polling_unit_id: string; lat: number; lng: number; created_at: string }>`
      select p.user_id, coalesce(m.display_name, 'Broadcaster') as display_name, p.polling_unit_id, p.lat, p.lng, p.created_at::text as created_at
      from positions p
      join (select user_id, max(id) as id from positions group by user_id) latest on latest.id = p.id
      join members m on m.user_id = p.user_id
      where p.kind = 'start' and p.visible = true and m.visible = true`;
    const mapLimited = settings.hierarchy_lock && privileges.length === 0;
    const live = mapLimited
      ? liveRows.filter((row) => membershipCurrent(member) && coversPlace(member?.plan || "", member?.polling_unit_id || "", member?.plan_zones || "", row.polling_unit_id))
      : liveRows;
    const mapHidden = mapLimited ? liveRows.length - live.length : 0;
    const scan = await sql<{ polling_unit_id: string; subscribers: number }>`
      select polling_unit_id, count(*)::int as subscribers from members
      where onboarded = true and polling_unit_id <> '' group by polling_unit_id order by subscribers desc limit 80`;
    const offers = await sql<{ polling_unit_id: string; open_kobo: number }>`
      select polling_unit_id, coalesce(sum(amount_kobo), 0)::int as open_kobo from sponsorships
      where status = 'open' and ends_at > now() group by polling_unit_id`;
    const contracts = await sql<{
      id: number;
      polling_unit_id: string;
      mode: string;
      amount_kobo: number;
      lock_kobo: number;
      starts_at: string;
      ends_at: string;
      status: string;
      rating: number | null;
      locked_by: string | null;
    }>`select id, polling_unit_id, mode, amount_kobo, lock_kobo, starts_at::text as starts_at, ends_at::text as ends_at, status, rating, locked_by
      from sponsorships where sponsor_id = ${context.userId} order by id desc limit 20`;
    const openSession = await sql<{
      id: number;
      kind: string;
      polling_unit_id: string;
      quality: string;
      started_at: string;
      lat: number | null;
      lng: number | null;
      video_id: number | null;
      billed_kobo: number;
    }>`select id, kind, polling_unit_id, quality, started_at::text as started_at, lat, lng, video_id, billed_kobo
      from sessions where user_id = ${context.userId} and stopped_at is null order by id desc limit 1`;
    const lists = await sql<{ id: number; title: string }>`select id, title from clip_lists where user_id = ${context.userId} order by id desc limit 30`;
    const clips = await sql<{
      id: number;
      list_id: number;
      video_id: number;
      polling_unit_id: string;
      camera_id: string;
      quality: string;
      started_at: string;
      ended_at: string | null;
      lat: number;
      lng: number;
      display_name: string;
    }>`select i.id, i.list_id, i.video_id, v.polling_unit_id, v.camera_id, v.quality, v.started_at::text as started_at, v.ended_at::text as ended_at, v.lat, v.lng, v.display_name
      from clip_items i join videos v on v.id = i.video_id where i.user_id = ${context.userId} order by i.id desc limit 200`;
    const collections = await sql<{ id: number; title: string }>`select id, title from collections where user_id = ${context.userId} order by id desc limit 30`;
    const collectionLists = await sql<{ collection_id: number; list_id: number }>`
      select cl.collection_id, cl.list_id from collection_lists cl
      join collections c on c.id = cl.collection_id where c.user_id = ${context.userId}`;
    const elections = await sql<{
      id: number;
      title: string;
      held_on: string;
      kind: string;
      place: string;
      place_name: string;
    }>`select id, title, held_on::text as held_on, kind, place, place_name from elections order by held_on asc, id asc`;
    const payouts = await sql<{
      id: number;
      amount_kobo: number;
      account_name: string;
      account_number: string;
      status: string;
      created_at: string;
    }>`select id, amount_kobo, account_name, account_number, status, created_at::text as created_at
      from payouts where user_id = ${context.userId} order by id desc limit 8`;
    const covered = new Set(scan.map((row) => row.polling_unit_id));
    const coverage = [
      ...scan.map((row) => ({
        polling_unit_id: row.polling_unit_id,
        subscribers: row.subscribers,
        openKobo: offers.find((offer) => offer.polling_unit_id === row.polling_unit_id)?.open_kobo ?? 0,
      })),
      ...offers
        .filter((offer) => !covered.has(offer.polling_unit_id))
        .map((offer) => ({ polling_unit_id: offer.polling_unit_id, subscribers: 0, openKobo: offer.open_kobo })),
    ];
    return {
      paystack: await paystackConfigured(),
      settings,
      member,
      privileges,
      grabKobo: grabs[0]?.pu ?? 0,
      wardGrabKobo: grabs[0]?.ward ?? 0,
      subscribers: subscribers[0]?.n ?? 0,
      notes,
      jobs,
      bonds,
      groups,
      live,
      scan: coverage,
      contracts,
      session: openSession[0] ?? null,
      quotes: quotesFor(settings, member?.wallet_kobo ?? 0),
      mapLimited,
      mapHidden,
      lists,
      clips,
      collections,
      collectionLists,
      elections,
      payouts,
      userGroups: await myGroups(sql, context.userId),
    };
  });

const profileInput = z.object({
  displayName: z.string().trim().min(2).max(80),
  email: z.string().trim().max(120).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a real email address."),
  wardId: z.string().trim().regex(/^[0-9A-Za-z]{1,12}(?:\/[0-9A-Za-z]{1,12}){2}$/),
  pollingUnitId: z.string().trim().regex(/^[0-9A-Za-z]{1,12}(?:\/[0-9A-Za-z]{1,12}){3}$/),
  areaKind: z.enum(["city", "remote"]),
  partyCode: z.string().trim().max(8),
  partyAgent: z.boolean(),
});

export const saveProfile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(profileInput)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    if (!data.pollingUnitId.startsWith(`${data.wardId}/`)) throw new Error("Polling unit must sit inside the ward.");
    if (data.partyCode && !PARTY_CODES.has(data.partyCode)) throw new Error("That party is not on the INEC list.");
    if (data.partyAgent && !data.partyCode) throw new Error("A party agent has to name the party.");
    const email = data.email.toLowerCase();
    const agent = Boolean(data.partyCode) && data.partyAgent;
    await sql`insert into members (user_id, display_name, role, ward_id, polling_unit_id, area_kind, party_code, party_agent, email)
      values (${context.userId}, ${data.displayName}, 'both', ${data.wardId}, ${data.pollingUnitId}, ${data.areaKind}, ${data.partyCode}, ${agent}, ${email})
      on conflict (user_id) do update set display_name = excluded.display_name, role = 'both', ward_id = excluded.ward_id,
        polling_unit_id = excluded.polling_unit_id, area_kind = excluded.area_kind, party_code = excluded.party_code,
        party_agent = excluded.party_agent, email = excluded.email`;
    await claimCognitoEmail(sql, context.userId, email);
    return { ok: true };
  });

export const setVisibility = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ visible: z.boolean() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`update members set visible = ${data.visible} where user_id = ${context.userId}`;
    return { ok: true };
  });

const payInput = z.object({
  purpose: z.enum(["onboard", "wallet", "sponsor", "lock", "bond", "group"]),
  origin: z.string().url(),
  amountKobo: z.number().int().positive().optional(),
  pollingUnitId: z.string().trim().max(40).optional(),
  mode: z.enum(["bond", "credit", "ginger", "locked", "open"]).optional(),
  lockKobo: z.number().int().nonnegative().optional(),
  startsAt: z.string().min(8).optional(),
  endsAt: z.string().min(8).optional(),
  sponsorshipId: z.number().int().positive().optional(),
  title: z.string().trim().max(80).optional(),
  creditKobo: z.number().int().nonnegative().optional(),
  note: z.string().trim().max(240).optional(),
  groupId: z.number().int().positive().optional(),
  plan: z.enum(["basic", "state", "zone", "zones", "country", "extra", "presidential"]).optional(),
  zones: z.string().trim().max(80).optional(),
  code: z.string().trim().max(16).optional(),
});

export const beginPayment = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(payInput)
  .handler(async ({ context, data }) => openPayment(context.userId, data));

async function openPayment(userId: string, data: z.infer<typeof payInput>) {
    const secret = serverEnv("PAYSTACK_SECRET_KEY");
    if (!secret) throw new Error("PAYSTACK_SECRET_KEY is not set on the server.");
    const sql = await getSql();
    const member = await ensureMember(sql, userId);
    if (!member) throw new Error("The wallet could not be opened.");
    const settings = await settingsOf(sql);
    const email = await emailOf(sql, userId);
    if (!email) throw new Error("This account has no email for Paystack.");
    let amount = data.amountKobo ?? 0;
    const meta: Record<string, string | number> = {};
    if (data.purpose === "onboard") {
      if (!member.polling_unit_id) throw new Error("Save your polling unit before you buy a membership.");
      const plan = planById(data.plan || "basic");
      if (!plan) throw new Error("That membership level is not sold.");
      let zones = "";
      if (plan.id === "zones") {
        const home = zoneOfState(stateOfUnit(member.polling_unit_id))?.id ?? "";
        const picked = [...new Set([home, ...(data.zones || "").split(",").map((item) => item.trim())])].filter((id) => ZONES.some((zone) => zone.id === id));
        if (!home || picked.length !== 2) throw new Error("People's Favorite covers your own geo-zone and exactly one more.");
        zones = picked.join(",");
      }
      amount = plan.naira * 100;
      const code = await resellerPrice(sql, userId, data.code || "");
      if (code) {
        const split = resellerSplit(amount, code.buyer_percent);
        amount = split.payKobo;
        meta.codeId = code.id;
        meta.code = code.code;
        meta.buyerPercent = split.buyerPercent;
        meta.ownerKobo = split.ownerKobo;
        meta.ownerId = code.user_id;
      }
      meta.plan = plan.id;
      meta.zones = zones;
    } else if (data.purpose === "wallet") {
      if (amount < 10000 || amount > 50_000_000) throw new Error("Wallet top-up must be between ₦100 and ₦500,000.");
    } else if (!membershipCurrent(member)) {
      throw new Error("A current 2-year membership is required before any other service.");
    } else if (data.purpose === "sponsor") {
      if (!data.pollingUnitId || !data.mode) throw new Error("Sponsorship is incomplete.");
      const window = parseWindow(data.startsAt, data.endsAt);
      if (amount < 100000) throw new Error("Sponsorship starts at ₦1,000.");
      const mode = canonMode(data.mode);
      if (mode === "bond" && (!data.lockKobo || data.lockKobo >= amount)) {
        throw new Error("The bond deposit must be set, and it must be less than the sponsorship.");
      }
      meta.pollingUnitId = data.pollingUnitId;
      meta.mode = mode;
      meta.lockKobo = mode === "bond" ? data.lockKobo || 0 : 0;
      meta.startsAt = window.startsAt;
      meta.endsAt = window.endsAt;
      if (data.groupId) {
        const owned = await sql<{ name: string }>`select name from user_groups where id = ${data.groupId}`;
        if (!owned[0]) throw new Error("Select a user group from the list.");
        meta.groupId = data.groupId;
        meta.groupName = owned[0].name;
      }
    } else if (data.purpose === "lock") {
      if (!data.sponsorshipId) throw new Error("Choose a sponsorship to lock.");
      const rows = await sql<{ lock_kobo: number; ward_id: string; status: string }>`
        select lock_kobo, ward_id, status from sponsorships where id = ${data.sponsorshipId}`;
      const offer = rows[0];
      if (!offer || offer.status !== "open") throw new Error("That sponsorship is no longer open.");
      if (!member.ward_id || member.ward_id !== offer.ward_id) {
        throw new Error("Only someone registered in that ward can lock it.");
      }
      if (!offer.lock_kobo) throw new Error("This offer is not a locked sponsorship.");
      amount = offer.lock_kobo;
      meta.sponsorshipId = data.sponsorshipId;
    } else if (data.purpose === "bond") {
      throw new Error("A bond is posted only against a Bond Contract. Open Grab a job and lock that sponsorship.");
    } else if (data.purpose === "group") {
      if (!data.pollingUnitId || !data.title || amount < 100000) throw new Error("A camera group needs a title, a unit, and at least ₦1,000.");
      meta.pollingUnitId = data.pollingUnitId;
      meta.title = data.title;
      meta.creditKobo = data.creditKobo || 0;
    }
    const reference = `erl_${crypto.randomUUID()}`;
    await sql`insert into payments (user_id, reference, purpose, amount_kobo, meta) values (${userId}, ${reference}, ${data.purpose}, ${amount}, ${JSON.stringify(meta)})`;
    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        amount,
        reference,
        callback_url: `${data.origin.replace(/\/$/, "")}/pay/callback`,
        metadata: { userId, purpose: data.purpose },
      }),
    });
    const body = (await response.json()) as { status?: boolean; data?: { authorization_url?: string }; message?: string };
    if (!body.status || !body.data?.authorization_url) {
      throw new Error(body.message || "Paystack did not start the payment.");
    }
    return { url: body.data.authorization_url, reference };
}

export const confirmPayment = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ reference: z.string().min(8).max(80) }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const owned = await sql<{ user_id: string }>`select user_id from payments where reference = ${data.reference}`;
    if (!owned[0] || owned[0].user_id !== context.userId) throw new Error("This payment belongs to another account.");
    const amount = await verifyWithPaystack(data.reference);
    return applyPayment(sql, data.reference, amount);
  });

export async function applyVerifiedPayment(sql: Sql, reference: string, amount: number) {
  return applyPayment(sql, reference, amount);
}

const sessionInput = z.object({
  kind: z.enum(["upload", "view"]),
  quality: z.enum(QUALITIES),
  pollingUnitId: z.string().trim().regex(/^[0-9A-Za-z]{1,12}(?:\/[0-9A-Za-z]{1,12}){3}$/),
  lat: z.number().gte(-90).lte(90),
  lng: z.number().gte(-180).lte(180),
  frameWidth: z.number().int().min(16).max(7680).optional(),
  frameHeight: z.number().int().min(16).max(4320).optional(),
  cameraId: z.string().trim().max(80).optional(),
  videoId: z.number().int().positive().optional(),
});

export const startSession = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(sessionInput)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const member = await ensureMember(sql, context.userId);
    if (!member) throw new Error("The wallet could not be opened.");
    await assertRegion(sql, member, data.pollingUnitId);
    const settings = await settingsOf(sql);
    await assertCeiling(sql, settings);
    let quality: PictureQuality = data.quality;
    if (data.kind === "upload") {
      const measured = qualityFromFrame(data.frameWidth ?? 0, data.frameHeight ?? 0);
      if (!measured) throw new Error("The camera did not report a picture size, so this upload cannot be priced.");
      quality = measured;
    }
    if (data.kind === "view" && data.videoId) {
      const row = await sql<{ quality: string }>`select quality from videos where id = ${data.videoId}`;
      if (!row[0]) throw new Error("That recording is not in the archive.");
      if ((QUALITIES as readonly string[]).includes(row[0].quality)) quality = row[0].quality as PictureQuality;
    }
    const price = priceOf(settings, data.kind, quality);
    const credit = data.kind === "upload" ? await availableCredit(sql, context.userId, data.pollingUnitId) : 0;
    const seconds = secondsFor(member.wallet_kobo + credit, price.rateKobo);
    if (seconds !== null && seconds < 1) throw new Error("The wallet cannot cover even one second at this quality. Top up first.");
    const open = await sql<{ id: number }>`select id from sessions where user_id = ${context.userId} and stopped_at is null limit 1`;
    if (open[0]) throw new Error("Stop the session that is already running.");
    let videoId = data.videoId ?? null;
    if (data.kind === "upload") {
      const camera = data.cameraId || `cam-${context.userId.slice(0, 8)}`;
      const created = await sql<{ id: number }>`insert into videos (user_id, display_name, polling_unit_id, camera_id, quality, lat, lng, server_started_at, retain_until)
        values (${context.userId}, ${member.display_name}, ${data.pollingUnitId}, ${camera}, ${quality}, ${data.lat}, ${data.lng}, now(), now() + interval '30 days') returning id`;
      videoId = created[0]?.id ?? null;
    }
    await sql`insert into sessions (user_id, kind, polling_unit_id, quality, lat, lng, video_id)
      values (${context.userId}, ${data.kind}, ${data.pollingUnitId}, ${quality}, ${data.lat}, ${data.lng}, ${videoId})`;
    await sql`insert into positions (user_id, polling_unit_id, lat, lng, kind, visible) values (${context.userId}, ${data.pollingUnitId}, ${data.lat}, ${data.lng}, 'start', ${member.visible})`;
    return { ok: true, videoId, seconds, rateKobo: price.rateKobo, awsKobo: price.awsKobo, multiplier: price.multiplier };
  });

async function meterSession(
  sql: Sql,
  userId: string,
  close: boolean,
  frame?: { width: number; height: number },
  bytes?: number,
) {
  const open = await sql<{
    id: number;
    kind: "upload" | "view";
    polling_unit_id: string;
    quality: string;
    started_at: string;
    last_meter_at: string;
    billed_kobo: number;
    video_id: number | null;
    lat: number | null;
    lng: number | null;
  }>`select id, kind, polling_unit_id, quality, started_at::text as started_at, last_meter_at::text as last_meter_at, billed_kobo, video_id, lat, lng
    from sessions where user_id = ${userId} and stopped_at is null order by id desc limit 1`;
  const session = open[0];
  if (!session) throw new Error("No session is running.");
  const settings = await settingsOf(sql);
  let quality = (QUALITIES as readonly string[]).includes(session.quality) ? session.quality as VideoQuality : "480";
  if (session.kind === "upload") {
    const fromFrame = frame ? qualityFromFrame(frame.width, frame.height) : null;
    const since = Math.max(0, Date.now() - new Date(session.last_meter_at).getTime());
    const fromBits = qualityFromBitrate(bytes ?? 0, since);
    const raised = higherQuality(higherQuality(quality, fromFrame), fromBits);
    if (raised !== quality) {
      quality = raised;
      await sql`update sessions set quality = ${quality} where id = ${session.id}`;
      if (session.video_id) await sql`update videos set quality = ${quality} where id = ${session.video_id}`;
    }
  }
  const price = priceOf(settings, session.kind, quality);
  const elapsedMs = Math.max(0, Date.now() - new Date(session.started_at).getTime());
  const owed = price.rateKobo <= 0 ? 0 : Math.floor((elapsedMs * price.rateKobo) / 60000);
  let delta = Math.max(0, owed - Number(session.billed_kobo));
  const block = price.rateKobo;
  if (block > 0 && delta > block) delta = block;
  const member = await memberOf(sql, userId);
  let wallet = member?.wallet_kobo ?? 0;
  let exhausted = false;
  let fromCredit = 0;
  if (session.kind === "upload" && delta > 0) {
    fromCredit = await drawCredit(sql, userId, session.polling_unit_id, delta);
    delta -= fromCredit;
  }
  if (delta > wallet) {
    delta = wallet;
    exhausted = price.rateKobo > 0;
  }
  if (delta > 0) {
    const cogs = price.rateKobo > 0 ? Math.round((delta / price.rateKobo) * price.usdMicros) : 0;
    try {
      const taken = await postWallet(sql, {
        userId,
        amountKobo: delta,
        direction: "debit",
        reason: session.kind,
        key: `meter:${session.id}:${Number(session.billed_kobo) + fromCredit + delta}`,
        settled: true,
        cogsUsdMicros: cogs,
      });
      wallet = taken.walletKobo;
    } catch {
      delta = 0;
      exhausted = true;
      wallet = 0;
    }
  }
  const billed = Number(session.billed_kobo) + fromCredit + delta;
  const creditLeft = session.kind === "upload" ? await availableCredit(sql, userId, session.polling_unit_id) : 0;
  const stop = close || exhausted || (price.rateKobo > 0 && wallet <= 0 && creditLeft <= 0 && elapsedMs > 0);
  let archived: {
    id: number;
    polling_unit_id: string;
    camera_id: string;
    quality: string;
    lat: number;
    lng: number;
    started_at: string;
    ended_at: string | null;
    status: string;
  } | null = null;
  if (stop) {
    await sql`update sessions set stopped_at = now(), last_meter_at = now(), billed_kobo = ${billed}, minutes = ${Math.max(1, Math.ceil(elapsedMs / 60000))}, amount_kobo = ${billed} where id = ${session.id}`;
    if (session.kind === "upload" && session.video_id) {
      const kept = exhausted;
      await sql`update videos set ended_at = now(), status = ${kept ? "archived" : "closed"}, upload_kobo = greatest(upload_kobo, ${billed}) where id = ${session.video_id}`;
      if (kept) {
        const rows = await sql<{
          id: number;
          polling_unit_id: string;
          camera_id: string;
          quality: string;
          lat: number;
          lng: number;
          started_at: string;
          ended_at: string | null;
          status: string;
        }>`select id, polling_unit_id, camera_id, quality, lat, lng, started_at::text as started_at, ended_at::text as ended_at, status
          from videos where id = ${session.video_id}`;
        archived = rows[0] ?? null;
      }
    }
  } else {
    await sql`update sessions set billed_kobo = ${billed}, last_meter_at = now() where id = ${session.id}`;
  }
  return {
    stop,
    exhausted,
    walletKobo: wallet,
    remainingSeconds: secondsFor(wallet + creditLeft, price.rateKobo),
    rateKobo: price.rateKobo,
    chargedKobo: billed,
    quality,
    lat: session.lat,
    lng: session.lng,
    startedAt: session.started_at,
    pollingUnitId: session.polling_unit_id,
    kind: session.kind,
    archivedOnDevice: archived,
  };
}

export const tickSession = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    frameWidth: z.number().int().min(16).max(7680).optional(),
    frameHeight: z.number().int().min(16).max(4320).optional(),
    bytes: z.number().int().min(0).max(500_000_000).optional(),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const frame = data.frameWidth && data.frameHeight ? { width: data.frameWidth, height: data.frameHeight } : undefined;
    return meterSession(sql, context.userId, false, frame, data.bytes);
  });

export const stopSession = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ lat: z.number().gte(-90).lte(90), lng: z.number().gte(-180).lte(180) }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const result = await meterSession(sql, context.userId, true);
    const member = await memberOf(sql, context.userId);
    await sql`insert into positions (user_id, polling_unit_id, lat, lng, kind, visible)
      values (${context.userId}, ${result.pollingUnitId}, ${data.lat}, ${data.lng}, 'stop', ${member?.visible ?? false})`;
    return result;
  });

export const rateContract = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ sponsorshipId: z.number().int().positive(), rating: z.number().int().min(1).max(10) }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql<{
      sponsor_id: string;
      status: string;
      locked_by: string | null;
      amount_kobo: number;
      lock_kobo: number;
      platform_percent: number;
      polling_unit_id: string;
      starts_at: string;
      ends_at: string;
    }>`select sponsor_id, status, locked_by, amount_kobo, lock_kobo, platform_percent, polling_unit_id, starts_at::text as starts_at, ends_at::text as ends_at
      from sponsorships where id = ${data.sponsorshipId}`;
    const offer = rows[0];
    if (!offer || offer.sponsor_id !== context.userId) throw new Error("Only the sponsor can rate this contract.");
    if (offer.status !== "locked" || !offer.locked_by) throw new Error("Nothing is locked on this contract yet.");
    if (new Date(offer.ends_at).getTime() > Date.now()) throw new Error("Rate the contract after the window ends.");
    if (data.rating === 1) {
      await sql`update sponsorships set rating = 1, status = 'disputed' where id = ${data.sponsorshipId}`;
      return { status: "disputed" };
    }
    const payout = offer.lock_kobo + netOfCut(offer.amount_kobo, offer.platform_percent);
    await sql`update members set wallet_kobo = wallet_kobo + ${payout} where user_id = ${offer.locked_by}`;
    await sql`update sponsorships set rating = ${data.rating}, status = 'closed' where id = ${data.sponsorshipId}`;
    return { status: "closed", payoutKobo: payout };
  });

export const resolveDispute = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ sponsorshipId: z.number().int().positive(), pay: z.boolean() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "disputes");
    const rows = await sql<{ sponsor_id: string; locked_by: string | null; amount_kobo: number; lock_kobo: number; platform_percent: number; status: string }>`
      select sponsor_id, locked_by, amount_kobo, lock_kobo, platform_percent, status from sponsorships where id = ${data.sponsorshipId}`;
    const offer = rows[0];
    if (!offer || offer.status !== "disputed" || !offer.locked_by) throw new Error("That contract is not disputed.");
    if (data.pay) {
      const payout = offer.lock_kobo + netOfCut(offer.amount_kobo, offer.platform_percent);
      await sql`update members set wallet_kobo = wallet_kobo + ${payout} where user_id = ${offer.locked_by}`;
    } else {
      await sql`update members set wallet_kobo = wallet_kobo + ${netOfCut(offer.amount_kobo, offer.platform_percent)} where user_id = ${offer.sponsor_id}`;
    }
    await sql`update sponsorships set status = ${data.pay ? "closed" : "forfeited"} where id = ${data.sponsorshipId}`;
    return { ok: true };
  });

export const settleOpen = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ sponsorshipId: z.number().int().positive() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql<{
      sponsor_id: string;
      status: string;
      mode: string;
      amount_kobo: number;
      platform_percent: number;
      polling_unit_id: string;
      starts_at: string;
      ends_at: string;
    }>`select sponsor_id, status, mode, amount_kobo, platform_percent, polling_unit_id, starts_at::text as starts_at, ends_at::text as ends_at
      from sponsorships where id = ${data.sponsorshipId}`;
    const offer = rows[0];
    if (!offer || (offer.mode !== "open" && offer.mode !== "ginger") || offer.status !== "open") throw new Error("That sponsorship cannot be settled.");
    if (new Date(offer.ends_at).getTime() > Date.now()) throw new Error("Settle the share after the window ends.");
    const priv = await privilegesOf(sql, context.userId);
    const staff = priv.includes("owner") || priv.includes("disputes");
    if (offer.sponsor_id !== context.userId && !staff) throw new Error("Only the sponsor or disputes staff can settle this.");
    const people = await sql<{ user_id: string }>`select distinct user_id from positions
      where polling_unit_id = ${offer.polling_unit_id} and kind = 'start' and created_at >= ${offer.starts_at} and created_at <= ${offer.ends_at}`;
    if (people.length === 0) {
      const refund = netOfCut(offer.amount_kobo, offer.platform_percent);
      await sql`update members set wallet_kobo = wallet_kobo + ${refund} where user_id = ${offer.sponsor_id}`;
      await sql`update sponsorships set status = 'closed' where id = ${data.sponsorshipId}`;
      return { paid: 0, refundKobo: refund };
    }
    const each = Math.floor(netOfCut(offer.amount_kobo, offer.platform_percent) / people.length);
    for (const person of people) {
      await sql`update members set wallet_kobo = wallet_kobo + ${each} where user_id = ${person.user_id}`;
    }
    await sql`update sponsorships set status = 'closed' where id = ${data.sponsorshipId}`;
    return { paid: people.length, eachKobo: each };
  });

export const joinGroup = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ groupId: z.number().int().positive() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const member = await memberOf(sql, context.userId);
    if (!membershipCurrent(member)) throw new Error("A current 2-year membership is required before joining a camera group.");
    const groups = await sql<{ credit_kobo: number; pool_kobo: number; polling_unit_id: string }>`
      select credit_kobo, pool_kobo, polling_unit_id from camera_groups where id = ${data.groupId}`;
    const group = groups[0];
    if (!group) throw new Error("That camera group does not exist.");
    const inserted = await sql<{ user_id: string }>`insert into group_members (group_id, user_id) values (${data.groupId}, ${context.userId})
      on conflict do nothing returning user_id`;
    if (!inserted[0]) return { ok: true, already: true };
    if (group.credit_kobo > 0) {
      const taken = await sql<{ id: number }>`update camera_groups set pool_kobo = pool_kobo - ${group.credit_kobo}
        where id = ${data.groupId} and pool_kobo >= ${group.credit_kobo} returning id`;
      if (!taken[0]) {
        await sql`delete from group_members where group_id = ${data.groupId} and user_id = ${context.userId}`;
        throw new Error("The sponsor has no credit left for new cameras.");
      }
      await sql`update members set wallet_kobo = wallet_kobo + ${group.credit_kobo} where user_id = ${context.userId}`;
    }
    return { ok: true, already: false };
  });

export const postGroupMessage = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ groupId: z.number().int().positive(), body: z.string().trim().min(1).max(400) }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql<{ user_id: string }>`select g.owner_id as user_id from camera_groups g
      left join group_members m on m.group_id = g.id and m.user_id = ${context.userId}
      where g.id = ${data.groupId} and (g.owner_id = ${context.userId} or m.user_id is not null) limit 1`;
    if (!rows[0]) throw new Error("Join the camera group before writing in it.");
    await sql`insert into group_messages (group_id, user_id, body) values (${data.groupId}, ${context.userId}, ${data.body})`;
    return { ok: true };
  });

const ELECTION_KINDS = ["general", "gubernatorial", "state", "lga", "assembly", "representatives", "senate"] as const;

export const saveElection = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    title: z.string().trim().min(2).max(120),
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    kind: z.enum(ELECTION_KINDS),
    place: z.string().trim().max(40),
    placeName: z.string().trim().max(120),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "locks");
    const when = new Date(`${data.day}T00:00:00Z`);
    if (Number.isNaN(when.getTime())) throw new Error("That day is not a real date.");
    const statePlace = /^[0-9A-Za-z]{1,12}$/;
    const lgaPlace = /^[0-9A-Za-z]{1,12}\/[0-9A-Za-z]{1,12}$/;
    if (data.kind === "general") {
      if (data.place) throw new Error("A general election covers the whole country.");
    } else if (data.kind === "lga") {
      if (!lgaPlace.test(data.place)) throw new Error("Pick the state and the LGA.");
    } else if (!statePlace.test(data.place)) {
      throw new Error("Pick the state for this election.");
    }
    await sql`insert into elections (title, held_on, kind, place, place_name)
      values (${data.title}, ${data.day}, ${data.kind}, ${data.place}, ${data.placeName})`;
    return { ok: true };
  });

export const saveRates = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    onboardingKobo: z.number().int().min(0),
    platformPercent: z.number().int().min(0).max(50),
    uploadMultiplier: z.number().int().min(1).max(1000),
    viewMultiplier: z.number().int().min(1).max(1000),
    extensionMultiplier: z.number().int().min(1).max(100),
    fxNairaPerUsd: z.number().int().min(1).max(100000),
    ceilingUsd: z.number().int().min(1).max(1_000_000),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "rates");
    const fx = data.fxNairaPerUsd * 100;
    await sql`update relay_settings set onboarding_kobo = ${data.onboardingKobo}, platform_percent = ${data.platformPercent},
      upload_multiplier = ${data.uploadMultiplier}, view_multiplier = ${data.viewMultiplier},
      extension_multiplier = ${data.extensionMultiplier},
      fx_kobo_per_usd = ${fx}, daily_ceiling_usd_cents = ${data.ceilingUsd * 100} where id = 1`;
    return { ok: true };
  });

export const saveLocks = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    regionalLock: z.boolean(),
    hierarchy: z.boolean().optional(),
    scope: z.string().trim().regex(/^(all|state:[0-9A-Za-z]{1,12}|ward:[0-9A-Za-z]{1,12}(?:\/[0-9A-Za-z]{1,12}){2}|pu:[0-9A-Za-z]{1,12}(?:\/[0-9A-Za-z]{1,12}){3})$/).optional(),
    scopeLocked: z.boolean().optional(),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "locks");
    await sql`update relay_settings set regional_lock = ${data.regionalLock} where id = 1`;
    if (typeof data.hierarchy === "boolean") {
      await sql`update relay_settings set hierarchy_lock = ${data.hierarchy} where id = 1`;
    }
    if (data.scope && typeof data.scopeLocked === "boolean") {
      await sql`insert into lock_overrides (scope, locked) values (${data.scope}, ${data.scopeLocked})
        on conflict (scope) do update set locked = excluded.locked`;
    }
    return { ok: true };
  });

export const quoteMembership = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    plan: z.enum(["basic", "state", "zone", "zones", "country", "extra", "presidential"]),
    code: z.string().trim().max(16).optional(),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const plan = planById(data.plan);
    if (!plan) throw new Error("That membership level is not sold.");
    const full = plan.naira * 100;
    const priced = await resellerPrice(sql, context.userId, data.code || "");
    const split = priced ? resellerSplit(full, priced.buyer_percent) : null;
    return {
      fullKobo: full,
      payKobo: split?.payKobo ?? full,
      discount: split?.buyerPercent ?? 0,
      ownerPercent: split?.ownerPercent ?? 0,
      code: priced?.code ?? "",
    };
  });

export const issueResellerCode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    code: z.string().trim().min(4).max(16),
    buyerPercent: z.number().int().min(0).max(25).default(25),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const member = await memberOf(sql, context.userId);
    if (!membershipCurrent(member) || !isResellerPlan(member.plan)) {
      throw new Error("Only Tier 1, Tier 1 Citizens Extra, and Presidential members can issue a reseller code.");
    }
    const code = cleanCode(data.code);
    if (!/^[A-Z0-9]{4,12}$/.test(code)) throw new Error("Use 4 to 12 letters or numbers.");
    const buyer = clampBuyer(data.buyerPercent);
    const active = await sql<{ n: number }>`select count(*)::int as n from reseller_codes where user_id = ${context.userId} and status = 'active'`;
    if ((active[0]?.n ?? 0) >= 5) throw new Error("Five active codes is the limit.");
    const taken = await sql<{ id: number }>`select id from reseller_codes where code = ${code}`;
    if (taken[0]) throw new Error("That code is already in use. Choose another.");
    await sql`insert into reseller_codes (user_id, code, buyer_percent) values (${context.userId}, ${code}, ${buyer})`;
    return { code, buyerPercent: buyer, ownerPercent: RESELLER_DISCOUNT - buyer };
  });

export const myResellerCodes = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    return sql<{ id: number; code: string; status: string; created_at: string; people: number; buyer_percent: number; earned_kobo: number }>`
      select c.id, c.code, c.status, c.buyer_percent, c.created_at::text as created_at,
        count(r.id)::int as people,
        coalesce(sum(r.owner_kobo), 0)::int as earned_kobo
      from reseller_codes c
      left join reseller_redemptions r on r.code_id = c.id
      where c.user_id = ${context.userId}
      group by c.id
      order by c.id desc`.then((rows) => rows.map((row) => ({
      ...row,
      people: Number(row.people),
      buyer_percent: Number(row.buyer_percent),
      earned_kobo: Number(row.earned_kobo),
    })));
  });

export const resellerBoard = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "staff");
    const settings = await settingsOf(sql);
    const days = settings.reseller_window_days;
    const rows = await sql<{
      id: number;
      code: string;
      status: string;
      user_id: string;
      display_name: string;
      plan: string;
      created_at: string;
      people: number;
      buyer_percent: number;
    }>`select c.id, c.code, c.status, c.buyer_percent, c.user_id, coalesce(m.display_name, '') as display_name, coalesce(m.plan, '') as plan,
        c.created_at::text as created_at,
        (select count(distinct r.user_id)::int from reseller_redemptions r
          where r.code_id = c.id and r.created_at > now() - (${days} || ' days')::interval) as people
      from reseller_codes c left join members m on m.user_id = c.user_id
      order by c.id desc limit 200`;
    const windowMs = days * 86_400_000;
    return {
      minUses: settings.reseller_min_uses,
      windowDays: days,
      codes: rows.map((row) => ({
        ...row,
        people: Number(row.people),
        failing: row.status === "active" && Date.now() - new Date(row.created_at).getTime() >= windowMs && Number(row.people) < settings.reseller_min_uses,
      })),
    };
  });

export const saveResellerRule = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    minUses: z.number().int().min(1).max(1000),
    windowDays: z.number().int().min(7).max(365),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "staff");
    await sql`update relay_settings set reseller_min_uses = ${data.minUses}, reseller_window_days = ${data.windowDays} where id = 1`;
    return { ok: true };
  });

export const setResellerCode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.number().int().positive(), status: z.enum(["active", "suspended"]) }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "staff");
    if (data.status === "suspended") {
      await sql`update reseller_codes set status = 'suspended', suspended_at = now() where id = ${data.id} and status = 'active'`;
    } else {
      await sql`update reseller_codes set status = 'active', suspended_at = null where id = ${data.id} and status = 'suspended'`;
    }
    return { ok: true };
  });

export const suspendFailingCodes = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "staff");
    const settings = await settingsOf(sql);
    const days = settings.reseller_window_days;
    const min = settings.reseller_min_uses;
    const rows = await sql<{ id: number }>`update reseller_codes c set status = 'suspended', suspended_at = now()
      where c.status = 'active'
        and c.created_at <= now() - (${days} || ' days')::interval
        and (select count(distinct r.user_id) from reseller_redemptions r
          where r.code_id = c.id and r.created_at > now() - (${days} || ' days')::interval) < ${min}
      returning c.id`;
    return { suspended: rows.length };
  });

export const setResellerShare = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.number().int().positive(), buyerPercent: z.number().int().min(0).max(25) }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const buyer = clampBuyer(data.buyerPercent);
    const rows = await sql<{ id: number }>`update reseller_codes set buyer_percent = ${buyer}
      where id = ${data.id} and user_id = ${context.userId} and status = 'active' returning id`;
    if (!rows[0]) throw new Error("That code is not yours, or it is suspended.");
    return { buyerPercent: buyer, ownerPercent: RESELLER_DISCOUNT - buyer };
  });

export const saveGps = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    scope: z.string().trim().regex(/^(all|state:[0-9A-Za-z]{1,12}|ward:[0-9A-Za-z]{1,12}(?:\/[0-9A-Za-z]{1,12}){2}|pu:[0-9A-Za-z]{1,12}(?:\/[0-9A-Za-z]{1,12}){3})$/),
    gpsOn: z.boolean(),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "locks");
    if (data.gpsOn) {
      await sql`delete from gps_overrides where scope = ${data.scope}`;
    } else {
      await sql`insert into gps_overrides (scope, gps_on) values (${data.scope}, false)
        on conflict (scope) do update set gps_on = false`;
    }
    return { ok: true };
  });

export const saveNotify = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ cityNotify: z.enum(["unit", "ward"]), remoteNotify: z.enum(["unit", "ward"]) }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "notify");
    await sql`update relay_settings set city_notify = ${data.cityNotify}, remote_notify = ${data.remoteNotify} where id = 1`;
    return { ok: true };
  });

export const inviteStaff = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    email: z.string().trim().email(),
    privileges: z.array(z.enum(["rates", "disputes", "staff", "locks", "notify"])).min(1),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "staff");
    const email = data.email.toLowerCase();
    const privileges = data.privileges.join(",");
    const existing = await sql<{ id: string }>`select id from "user" where lower(email) = ${email}`;
    if (existing[0]) {
      await sql`insert into staff (user_id, email, privileges) values (${existing[0].id}, ${email}, ${privileges})
        on conflict (user_id) do update set privileges = excluded.privileges, email = excluded.email`;
    } else {
      await sql`insert into staff_invites (email, privileges) values (${email}, ${privileges})
        on conflict (email) do update set privileges = excluded.privileges`;
    }
    return { ok: true };
  });

export const listDisputes = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "disputes");
    return sql<{
      id: number;
      polling_unit_id: string;
      amount_kobo: number;
      lock_kobo: number;
      locked_by: string | null;
      starts_at: string;
      ends_at: string;
    }>`select id, polling_unit_id, amount_kobo, lock_kobo, locked_by, starts_at::text as starts_at, ends_at::text as ends_at
      from sponsorships where status = 'disputed' order by id desc`;
  });

export const deliveryHistory = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ userId: z.string().min(1) }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requirePrivilege(sql, context.userId, "disputes");
    return sql<{ polling_unit_id: string; lat: number; lng: number; kind: string; created_at: string }>`
      select polling_unit_id, lat, lng, kind, created_at::text as created_at from positions
      where user_id = ${data.userId} order by id desc limit 30`;
  });

const unitInput = z.object({
  pollingUnitId: z.string().trim().regex(/^[0-9A-Za-z]{1,12}(?:\/[0-9A-Za-z]{1,12}){3}$/),
});

export const dashboardCounts = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    place: z.string().trim().max(40).regex(/^$|^[0-9A-Za-z]{1,12}(?:\/[0-9A-Za-z]{1,12}){0,3}$/),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const privileges = await privilegesOf(sql, context.userId);
    if (privileges.length === 0) throw new Error("Only staff can open the dashboard.");
    const place = data.place;
    const pattern = place ? `${place}/%` : "";
    const rows = await sql.query<{
      accounts: number;
      placed: number;
      onboarded: number;
      unpaid: number;
      visible: number;
      wallet_kobo: number;
      topup_kobo: number;
      topups: number;
      onboard_kobo: number;
      sponsor_kobo: number;
      payout_kobo: number;
      payouts: number;
      live_videos: number;
      archived_videos: number;
      uploading: number;
      viewing: number;
      open_bond: number;
      open_credit: number;
      open_ginger: number;
      locked: number;
      disputed: number;
      open_kobo: number;
      staff: number;
      invites: number;
    }>(
      `select
        (select count(*) from members m where $1 = '' or m.polling_unit_id = $1 or m.polling_unit_id like $2)::int as accounts,
        (select count(*) from members m where m.polling_unit_id <> '' and ($1 = '' or m.polling_unit_id = $1 or m.polling_unit_id like $2))::int as placed,
        (select count(*) from members m where m.onboarded = true and ($1 = '' or m.polling_unit_id = $1 or m.polling_unit_id like $2))::int as onboarded,
        (select count(*) from members m where m.onboarded = false and ($1 = '' or m.polling_unit_id = $1 or m.polling_unit_id like $2))::int as unpaid,
        (select count(*) from members m where m.visible = true and ($1 = '' or m.polling_unit_id = $1 or m.polling_unit_id like $2))::int as visible,
        (select coalesce(sum(m.wallet_kobo), 0) from members m where $1 = '' or m.polling_unit_id = $1 or m.polling_unit_id like $2)::int as wallet_kobo,
        (select coalesce(sum(p.amount_kobo), 0) from payments p join members m on m.user_id = p.user_id where p.status = 'success' and p.purpose = 'wallet' and ($1 = '' or m.polling_unit_id = $1 or m.polling_unit_id like $2))::int as topup_kobo,
        (select count(*) from payments p join members m on m.user_id = p.user_id where p.status = 'success' and p.purpose = 'wallet' and ($1 = '' or m.polling_unit_id = $1 or m.polling_unit_id like $2))::int as topups,
        (select coalesce(sum(p.amount_kobo), 0) from payments p join members m on m.user_id = p.user_id where p.status = 'success' and p.purpose = 'onboard' and ($1 = '' or m.polling_unit_id = $1 or m.polling_unit_id like $2))::int as onboard_kobo,
        (select coalesce(sum(p.amount_kobo), 0) from payments p join members m on m.user_id = p.user_id where p.status = 'success' and p.purpose = 'sponsor' and ($1 = '' or m.polling_unit_id = $1 or m.polling_unit_id like $2))::int as sponsor_kobo,
        (select coalesce(sum(o.amount_kobo), 0) from payouts o join members m on m.user_id = o.user_id where o.status <> 'failed' and ($1 = '' or m.polling_unit_id = $1 or m.polling_unit_id like $2))::int as payout_kobo,
        (select count(*) from payouts o join members m on m.user_id = o.user_id where o.status <> 'failed' and ($1 = '' or m.polling_unit_id = $1 or m.polling_unit_id like $2))::int as payouts,
        (select count(*) from videos v where v.status = 'live' and ($1 = '' or v.polling_unit_id = $1 or v.polling_unit_id like $2))::int as live_videos,
        (select count(*) from videos v where v.status = 'archived' and ($1 = '' or v.polling_unit_id = $1 or v.polling_unit_id like $2))::int as archived_videos,
        (select count(*) from sessions s where s.kind = 'upload' and s.stopped_at is null and ($1 = '' or s.polling_unit_id = $1 or s.polling_unit_id like $2))::int as uploading,
        (select count(*) from sessions s where s.kind = 'view' and s.stopped_at is null and ($1 = '' or s.polling_unit_id = $1 or s.polling_unit_id like $2))::int as viewing,
        (select count(*) from sponsorships s where s.status = 'open' and s.mode in ('bond', 'locked') and s.ends_at > now() and ($1 = '' or s.polling_unit_id = $1 or s.polling_unit_id like $2))::int as open_bond,
        (select count(*) from sponsorships s where s.status = 'open' and s.mode = 'credit' and s.ends_at > now() and ($1 = '' or s.polling_unit_id = $1 or s.polling_unit_id like $2))::int as open_credit,
        (select count(*) from sponsorships s where s.status = 'open' and s.mode = 'ginger' and s.ends_at > now() and ($1 = '' or s.polling_unit_id = $1 or s.polling_unit_id like $2))::int as open_ginger,
        (select count(*) from sponsorships s where s.status = 'locked' and ($1 = '' or s.polling_unit_id = $1 or s.polling_unit_id like $2))::int as locked,
        (select count(*) from sponsorships s where s.status = 'disputed' and ($1 = '' or s.polling_unit_id = $1 or s.polling_unit_id like $2))::int as disputed,
        (select coalesce(sum(s.amount_kobo), 0) from sponsorships s where s.status = 'open' and s.ends_at > now() and ($1 = '' or s.polling_unit_id = $1 or s.polling_unit_id like $2))::int as open_kobo,
        (select count(*) from staff)::int as staff,
        (select count(*) from staff_invites)::int as invites`,
      [place, pattern],
    );
    const row = rows[0];
    if (!row) throw new Error("The dashboard could not be counted.");
    return {
      accounts: Number(row.accounts),
      placed: Number(row.placed),
      onboarded: Number(row.onboarded),
      unpaid: Number(row.unpaid),
      visible: Number(row.visible),
      walletKobo: Number(row.wallet_kobo),
      topupKobo: Number(row.topup_kobo),
      topups: Number(row.topups),
      onboardKobo: Number(row.onboard_kobo),
      sponsorKobo: Number(row.sponsor_kobo),
      payoutKobo: Number(row.payout_kobo),
      payouts: Number(row.payouts),
      liveVideos: Number(row.live_videos),
      archivedVideos: Number(row.archived_videos),
      uploading: Number(row.uploading),
      viewing: Number(row.viewing),
      openBond: Number(row.open_bond),
      openCredit: Number(row.open_credit),
      openGinger: Number(row.open_ginger),
      locked: Number(row.locked),
      disputed: Number(row.disputed),
      openKobo: Number(row.open_kobo),
      staff: Number(row.staff),
      invites: Number(row.invites),
    };
  });

export const listMembers = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    place: z.string().trim().max(40).regex(/^$|^[0-9A-Za-z]{1,12}(?:\/[0-9A-Za-z]{1,12}){0,3}$/),
    onboarded: z.enum(["all", "yes", "no"]),
    party: z.string().trim().max(8),
    agent: z.enum(["all", "yes", "no"]),
    name: z.string().trim().max(80),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const privileges = await privilegesOf(sql, context.userId);
    if (privileges.length === 0) throw new Error("Only staff can list members.");
    if (data.party && data.party !== "none" && !PARTY_CODES.has(data.party)) throw new Error("That party is not on the INEC list.");
    const clauses = ["polling_unit_id <> ''"];
    const params: unknown[] = [];
    if (data.place) {
      params.push(data.place, `${data.place}/%`);
      clauses.push(`(polling_unit_id = $${params.length - 1} or polling_unit_id like $${params.length})`);
    }
    if (data.onboarded === "yes") clauses.push("onboarded = true");
    if (data.onboarded === "no") clauses.push("onboarded = false");
    if (data.party === "none") clauses.push("party_code = ''");
    else if (data.party) {
      params.push(data.party);
      clauses.push(`party_code = $${params.length}`);
    }
    if (data.agent === "yes") clauses.push("party_agent = true");
    if (data.agent === "no") clauses.push("party_agent = false");
    const name = data.name.replace(/[%_]/g, "");
    if (name) {
      params.push(`%${name.toLowerCase()}%`);
      clauses.push(`(lower(display_name) like $${params.length} or lower(email) like $${params.length})`);
    }
    const where = clauses.join(" and ");
    const totals = await sql.query<{ n: number }>(`select count(*)::int as n from members where ${where}`, params);
    const rows = await sql.query<{
      display_name: string;
      email: string;
      party_code: string;
      party_agent: boolean;
      area_kind: string;
      polling_unit_id: string;
      onboarded: boolean;
      plan: string;
      created_at: string;
    }>(
      `select display_name, email, party_code, party_agent, area_kind, polling_unit_id, onboarded, plan, created_at::text as created_at
       from members where ${where} order by display_name asc limit 500`,
      params,
    );
    return {
      total: Number(totals[0]?.n ?? 0),
      members: rows.map((row) => ({
        ...row,
        onboarded: row.onboarded === true || (row.onboarded as unknown) === "t" || (row.onboarded as unknown) === "true",
        party_agent: row.party_agent === true || (row.party_agent as unknown) === "t" || (row.party_agent as unknown) === "true",
      })),
    };
  });

export const scanPlace = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(unitInput)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const member = await memberOf(sql, context.userId);
    if (!member) throw new Error("Save your registration before scanning.");
    const subscribers = await sql<{ n: number }>`select count(*)::int as n from members where onboarded = true and polling_unit_id = ${data.pollingUnitId}`;
    const offers = await sql<{ id: number; mode: string; amount_kobo: number; lock_kobo: number; starts_at: string; ends_at: string; group_name: string }>`
      select id, mode, amount_kobo, lock_kobo, starts_at::text as starts_at, ends_at::text as ends_at, group_name
      from sponsorships where polling_unit_id = ${data.pollingUnitId} and status = 'open' and ends_at > now()
        and (group_id is null or group_id in (select group_id from user_group_members where user_id = ${context.userId}))
      order by id desc`;
    const bonds = await sql<{ id: number; display_name: string; amount_kobo: number; starts_at: string; ends_at: string; note: string }>`
      select b.id, coalesce(m.display_name, '') as display_name, b.amount_kobo, b.starts_at::text as starts_at, b.ends_at::text as ends_at, b.note
      from bonds b left join members m on m.user_id = b.user_id
      where b.polling_unit_id = ${data.pollingUnitId} and b.status = 'held' order by b.id desc`;
    return {
      pollingUnitId: data.pollingUnitId,
      subscribers: subscribers[0]?.n ?? 0,
      openKobo: offers.reduce((sum, offer) => sum + offer.amount_kobo, 0),
      offers,
      bonds,
    };
  });

export const contractTrail = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ sponsorshipId: z.number().int().positive() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql<{
      sponsor_id: string;
      locked_by: string | null;
      polling_unit_id: string;
      starts_at: string;
      ends_at: string;
      mode: string;
    }>`select sponsor_id, locked_by, polling_unit_id, starts_at::text as starts_at, ends_at::text as ends_at, mode
      from sponsorships where id = ${data.sponsorshipId}`;
    const offer = rows[0];
    if (!offer) throw new Error("That contract does not exist.");
    const priv = await privilegesOf(sql, context.userId);
    const staff = priv.includes("owner") || priv.includes("disputes");
    if (offer.sponsor_id !== context.userId && !staff) throw new Error("Only the sponsor or disputes staff can open this trail.");
    const points = offer.locked_by
      ? await sql<{ polling_unit_id: string; lat: number; lng: number; kind: string; created_at: string }>`
          select polling_unit_id, lat, lng, kind, created_at::text as created_at from positions
          where user_id = ${offer.locked_by} order by id desc limit 30`
      : await sql<{ polling_unit_id: string; lat: number; lng: number; kind: string; created_at: string }>`
          select polling_unit_id, lat, lng, kind, created_at::text as created_at from positions
          where polling_unit_id = ${offer.polling_unit_id} and kind = 'start'
            and created_at >= ${offer.starts_at} and created_at <= ${offer.ends_at}
          order by id desc limit 30`;
    return { pollingUnitId: offer.polling_unit_id, mode: offer.mode, points };
  });

export const listGroupMessages = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ groupId: z.number().int().positive() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const access = await sql<{ ok: number }>`select 1 as ok from camera_groups g
      left join group_members m on m.group_id = g.id and m.user_id = ${context.userId}
      where g.id = ${data.groupId} and (g.owner_id = ${context.userId} or m.user_id is not null) limit 1`;
    if (!access[0]) throw new Error("Join the camera group before reading it.");
    return sql<{ id: number; display_name: string; body: string; created_at: string }>`
      select gm.id, coalesce(mem.display_name, 'Camera') as display_name, gm.body, gm.created_at::text as created_at
      from group_messages gm left join members mem on mem.user_id = gm.user_id
      where gm.group_id = ${data.groupId} order by gm.id asc limit 80`;
  });

const puInput = z.string().trim().regex(/^[0-9A-Za-z]{1,12}(?:\/[0-9A-Za-z]{1,12}){3}$/);

export const locatePlace = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ lat: z.number().gte(-90).lte(90), lng: z.number().gte(-180).lte(180) }))
  .handler(async ({ data }) => locateFor(data.lat, data.lng));

async function locateFor(lat: number, lng: number) {
  const point = z.object({ lat: z.number().gte(-90).lte(90), lng: z.number().gte(-180).lte(180) }).parse({ lat, lng });
  const sql = await getSql();
  const points = await sql<{ polling_unit_id: string; lat: number; lng: number }>`
    select polling_unit_id, lat, lng from videos where polling_unit_id <> ''`;
  let nearest: { id: string; km: number } | null = null;
  for (const row of points) {
    const km = haversineKm(point.lat, point.lng, Number(row.lat), Number(row.lng));
    if (!nearest || km < nearest.km) nearest = { id: row.polling_unit_id, km };
  }
  if (nearest && nearest.km <= 3 && nearest.id.split("/").length === 4) {
    return { unit: nearest.id, note: "Filled from the nearest upload." };
  }
  const { placeFromCoordinates } = await import("./place-match.server");
  return placeFromCoordinates(point.lat, point.lng);
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const holdDaysInput = z.union([z.literal(90), z.literal(180), z.literal(365)]);

async function holdTerms(sql: Sql, userId: string, videoId: number, days: 90 | 180 | 365) {
  const settings = await settingsOf(sql);
  const rows = await sql<{
    user_id: string;
    quality: string;
    started_at: string;
    ended_at: string | null;
    retain_until: string;
    upload_kobo: number;
  }>`select user_id, quality, started_at::text as started_at, ended_at::text as ended_at,
      coalesce(retain_until, started_at + interval '30 days')::text as retain_until, upload_kobo
    from videos where id = ${videoId}`;
  const video = rows[0];
  if (!video) throw new Error("That recording is not in the archive.");
  const uploader = video.user_id === userId;
  const watched = await sql<{ ok: number }>`select 1 as ok from sessions where user_id = ${userId} and video_id = ${videoId} and kind = 'view' limit 1`;
  if (!uploader && !watched[0]) throw new Error("Only the uploader, or someone who has watched this video, can extend the lock.");
  const start = new Date(video.started_at);
  if (Number.isNaN(start.getTime())) throw new Error("This recording has no start time.");
  const target = new Date(start.getTime() + days * 86_400_000);
  const cap = new Date(start.getTime() + 365 * 86_400_000);
  if (target.getTime() - cap.getTime() > 60_000) throw new Error("A clip can be held for one year from the recording, and no longer.");
  const current = new Date(video.retain_until);
  if (target.getTime() <= current.getTime()) {
    throw new Error(`This clip is already held until ${current.toISOString()}. Pick a longer date.`);
  }
  const summed = await sql<{ kobo: number }>`select coalesce(sum(amount_kobo), 0)::int as kobo from sessions where video_id = ${videoId} and kind = 'upload'`;
  let basis = Math.max(Number(video.upload_kobo) || 0, Number(summed[0]?.kobo) || 0);
  if (basis < 1) {
    const quality = (QUALITIES as readonly string[]).includes(video.quality) ? video.quality as VideoQuality : "480";
    const end = video.ended_at ? new Date(video.ended_at).getTime() : Date.now();
    const minutes = Math.max(1, Math.ceil((end - start.getTime()) / 60_000));
    basis = minutes * priceOf(settings, "upload", quality).rateKobo;
  }
  const multiplier = Math.max(1, settings.extension_multiplier || 3);
  return {
    uploader,
    basis,
    multiplier,
    amount: basis * multiplier,
    target,
    current,
    days,
  };
}

export const quoteHold = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ videoId: z.number().int().positive(), days: holdDaysInput }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    return quoteHoldFor(sql, context.userId, data.videoId, data.days);
  });

async function quoteHoldFor(sql: Sql, userId: string, videoId: number, days: 90 | 180 | 365) {
  const terms = await holdTerms(sql, userId, videoId, days);
  return {
    amountKobo: terms.amount,
    basisKobo: terms.basis,
    multiplier: terms.multiplier,
    retainUntil: terms.target.toISOString(),
    role: terms.uploader ? "uploader" : "viewer",
  };
}

async function extendHoldFor(userId: string, videoId: number, days: 90 | 180 | 365) {
  const sql = await getSql();
  const terms = await holdTerms(sql, userId, videoId, days);
  const paid = await postWallet(sql, {
    userId,
    amountKobo: terms.amount,
    direction: "debit",
    reason: "retain",
    key: `retain:${videoId}:${userId}:${days}:${terms.target.toISOString()}`,
    settled: true,
  });
  if (!paid.applied) throw new Error(`The wallet does not have ₦${terms.amount / 100}. Top up, then try again.`);
  const until = terms.target.toISOString();
  const moved = await sql<{ retain_until: string }>`update videos
    set retain_until = ${until}, upload_kobo = greatest(upload_kobo, ${terms.basis})
    where id = ${videoId} and coalesce(retain_until, started_at + interval '30 days') < ${until}::timestamptz
    returning retain_until::text as retain_until`;
  if (!moved[0]) {
    await postWallet(sql, {
      userId,
      amountKobo: terms.amount,
      direction: "credit",
      reason: "retain-returned",
      key: `retain-returned:${videoId}:${userId}:${days}:${terms.target.toISOString()}`,
      settled: true,
    });
    throw new Error("This clip is already held at least that long. The wallet was not charged.");
  }
  const role = terms.uploader ? "uploader" : "viewer";
  await sql`insert into video_retentions (video_id, user_id, role, days, retain_until, basis_kobo, multiplier, amount_kobo)
    values (${videoId}, ${userId}, ${role}, ${days}, ${until}, ${terms.basis}, ${terms.multiplier}, ${terms.amount})`;
  return { retainUntil: moved[0].retain_until, amountKobo: terms.amount, multiplier: terms.multiplier, basisKobo: terms.basis, role };
}

export const extendHold = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ videoId: z.number().int().positive(), days: holdDaysInput }))
  .handler(async ({ context, data }) => extendHoldFor(context.userId, data.videoId, data.days));

export const queryVideos = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    pollingUnitId: puInput,
    startsAt: z.string().optional(),
    endsAt: z.string().optional(),
    quality: z.enum(["480", "540", "720", "1080"]).optional(),
    camera: z.enum(["rear", "front", "body", "drone"]).optional(),
  }))
  .handler(async ({ data }) => searchVideosFor(data));

const searchInput = z.object({
  pollingUnitId: puInput,
  startsAt: z.string().optional(),
  endsAt: z.string().optional(),
  quality: z.enum(["480", "540", "720", "1080"]).optional(),
  camera: z.enum(["rear", "front", "body", "drone"]).optional(),
});

async function searchVideosFor(raw: {
  pollingUnitId?: string;
  startsAt?: string;
  endsAt?: string;
  quality?: string;
  camera?: string;
}) {
  const data = searchInput.parse({
    pollingUnitId: raw.pollingUnitId,
    startsAt: raw.startsAt || undefined,
    endsAt: raw.endsAt || undefined,
    quality: raw.quality || undefined,
    camera: raw.camera || undefined,
  });
  const sql = await getSql();
  const window = openWindow(data.startsAt, data.endsAt);
  const camera = data.camera ? `${data.camera}%` : "%";
  const quality = data.quality ?? "";
  return sql<{
    id: number;
    display_name: string;
    camera_id: string;
    quality: string;
    lat: number;
    lng: number;
    started_at: string;
    ended_at: string | null;
    status: string;
    retain_until: string;
  }>`select id, display_name, camera_id, quality, lat, lng, started_at::text as started_at, ended_at::text as ended_at, status,
    coalesce(retain_until, started_at + interval '30 days')::text as retain_until
    from videos where polling_unit_id = ${data.pollingUnitId}
      and camera_id like ${camera}
      and (${quality} = '' or quality = ${quality})
      and started_at <= ${window.endsAt} and (ended_at is null or ended_at >= ${window.startsAt})
    order by started_at desc limit 80`;
}

export const saveClip = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    videoId: z.number().int().positive(),
    listId: z.number().int().positive().optional(),
    title: z.string().trim().min(1).max(80).optional(),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const video = await sql<{ id: number }>`select id from videos where id = ${data.videoId}`;
    if (!video[0]) throw new Error("That recording is not in the archive.");
    let listId = data.listId ?? 0;
    if (!listId) {
      const title = data.title || "Clip list";
      const created = await sql<{ id: number }>`insert into clip_lists (user_id, title) values (${context.userId}, ${title}) returning id`;
      listId = created[0]?.id ?? 0;
    } else {
      const owned = await sql<{ id: number }>`select id from clip_lists where id = ${listId} and user_id = ${context.userId}`;
      if (!owned[0]) throw new Error("That list is not yours.");
    }
    await sql`insert into clip_items (list_id, video_id, user_id) values (${listId}, ${data.videoId}, ${context.userId})`;
    return { listId };
  });

export const createCollection = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    title: z.string().trim().min(1).max(80),
    listIds: z.array(z.number().int().positive()).min(1).max(30),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const created = await sql<{ id: number }>`insert into collections (user_id, title) values (${context.userId}, ${data.title}) returning id`;
    const id = created[0]?.id;
    if (!id) throw new Error("The collection was not saved.");
    for (const listId of data.listIds) {
      const owned = await sql<{ id: number }>`select id from clip_lists where id = ${listId} and user_id = ${context.userId}`;
      if (!owned[0]) continue;
      await sql`insert into collection_lists (collection_id, list_id) values (${id}, ${listId}) on conflict do nothing`;
    }
    return { id };
  });

async function availableCredit(sql: Sql, userId: string, pollingUnitId: string) {
  const rows = await sql<{ total: number }>`select coalesce(sum(s.credit_left_kobo), 0)::int as total
    from sponsorships s
    join sponsorship_subs sub on sub.sponsorship_id = s.id and sub.user_id = ${userId}
    where s.mode = 'credit' and s.status = 'open' and s.polling_unit_id = ${pollingUnitId}
      and s.starts_at <= now() and s.ends_at > now()
      and (s.group_id is null or s.group_id in (select group_id from user_group_members where user_id = ${userId}))`;
  return Number(rows[0]?.total ?? 0);
}

async function drawCredit(sql: Sql, userId: string, pollingUnitId: string, amount: number) {
  let left = amount;
  let drawn = 0;
  const rows = await sql<{ id: number; credit_left_kobo: number }>`select s.id, s.credit_left_kobo
    from sponsorships s
    join sponsorship_subs sub on sub.sponsorship_id = s.id and sub.user_id = ${userId}
    where s.mode = 'credit' and s.status = 'open' and s.polling_unit_id = ${pollingUnitId}
      and s.starts_at <= now() and s.ends_at > now() and s.credit_left_kobo > 0
      and (s.group_id is null or s.group_id in (select group_id from user_group_members where user_id = ${userId}))
    order by s.ends_at asc`;
  for (const row of rows) {
    if (left <= 0) break;
    const take = Math.min(left, Number(row.credit_left_kobo));
    const updated = await sql<{ credit_left_kobo: number }>`update sponsorships set credit_left_kobo = credit_left_kobo - ${take}
      where id = ${row.id} and credit_left_kobo >= ${take} returning credit_left_kobo`;
    if (!updated[0]) continue;
    drawn += take;
    left -= take;
  }
  return drawn;
}

async function paystackJson(path: string, method: "GET" | "POST", body?: unknown) {
  const secret = serverEnv("PAYSTACK_SECRET_KEY");
  if (!secret) throw new Error("PAYSTACK_SECRET_KEY is not set on the server.");
  const response = await fetch(`https://api.paystack.co${path}`, {
    method,
    headers: { Authorization: `Bearer ${secret}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return await response.json() as { status?: boolean; message?: string; data?: unknown };
}

export const listBanks = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => {
    const banks: { name: string; code: string }[] = [];
    for (let page = 1; page <= 8; page += 1) {
      const body = await paystackJson(`/bank?country=nigeria&perPage=100&page=${page}&currency=NGN`, "GET");
      if (!body.status || !Array.isArray(body.data)) {
        if (page === 1) throw new Error(body.message || "Paystack did not list banks.");
        break;
      }
      const chunk = (body.data as { name?: string; code?: string }[])
        .filter((bank) => bank.name && bank.code)
        .map((bank) => ({ name: String(bank.name), code: String(bank.code) }));
      banks.push(...chunk);
      if (chunk.length < 100) break;
    }
    const seen = new Set<string>();
    return banks
      .filter((bank) => {
        if (seen.has(bank.code)) return false;
        seen.add(bank.code);
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  });

export const resolveAccount = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    bankCode: z.string().trim().min(2).max(10),
    accountNumber: z.string().trim().regex(/^\d{10}$/),
  }))
  .handler(async ({ data }) => {
    const body = await paystackJson(`/bank/resolve?account_number=${data.accountNumber}&bank_code=${encodeURIComponent(data.bankCode)}`, "GET");
    const resolved = body.data as { account_name?: string } | undefined;
    if (!body.status || !resolved?.account_name) throw new Error(body.message || "Paystack could not find that account.");
    return { accountName: resolved.account_name };
  });

export const cashOut = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    amountKobo: z.number().int().min(10000).max(50_000_000),
    bankCode: z.string().trim().min(2).max(10),
    accountNumber: z.string().trim().regex(/^\d{10}$/),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const resolved = await paystackJson(`/bank/resolve?account_number=${data.accountNumber}&bank_code=${encodeURIComponent(data.bankCode)}`, "GET");
    const accountName = (resolved.data as { account_name?: string } | undefined)?.account_name;
    if (!resolved.status || !accountName) throw new Error(resolved.message || "Paystack could not find that account.");
    const settings = await settingsOf(sql);
    const settled = await settledKobo(sql, context.userId, settings.settlement_days);
    if (data.amountKobo > settled) {
      throw new Error(`Only ₦${Math.floor(settled / 100).toLocaleString("en-NG")} has cleared the ${settings.settlement_days}-day settlement window.`);
    }
    const owed = await liabilityKobo(sql);
    const balance = await paystackJson("/balance", "GET");
    const rows = Array.isArray(balance.data) ? balance.data as { currency?: string; balance?: number }[] : [];
    const naira = rows.find((row) => row.currency === "NGN");
    if (!balance.status || !naira || typeof naira.balance !== "number") {
      throw new Error(balance.message || "Paystack did not report a naira balance.");
    }
    if (naira.balance < owed) {
      throw new Error("Cash out is stopped. Paystack does not cover the wallets and the money still held for sponsorships.");
    }
    const reference = `erl_out_${crypto.randomUUID()}`;
    const taken = await postWallet(sql, {
      userId: context.userId,
      amountKobo: data.amountKobo,
      direction: "debit",
      reason: "cashout",
      key: `cashout:${reference}`,
      settled: true,
    });
    if (!taken.applied) throw new Error("The wallet does not have that much. The smallest cash out is ₦100.");
    await sql`insert into payouts (user_id, reference, amount_kobo, bank_code, account_number, account_name)
      values (${context.userId}, ${reference}, ${data.amountKobo}, ${data.bankCode}, ${data.accountNumber}, ${accountName})`;
    const recipient = await paystackJson("/transferrecipient", "POST", {
      type: "nuban",
      name: accountName,
      account_number: data.accountNumber,
      bank_code: data.bankCode,
      currency: "NGN",
    });
    const recipientCode = (recipient.data as { recipient_code?: string } | undefined)?.recipient_code;
    if (!recipient.status || !recipientCode) {
      await postWallet(sql, { userId: context.userId, amountKobo: data.amountKobo, direction: "credit", reason: "cashout-returned", key: `cashout-return:${reference}`, settled: true });
      await sql`update payouts set status = 'failed' where reference = ${reference}`;
      throw new Error(recipient.message || "Paystack did not accept the bank account.");
    }
    const transfer = await paystackJson("/transfer", "POST", {
      source: "balance",
      amount: data.amountKobo,
      recipient: recipientCode,
      reason: "Election Relay wallet cash out",
      reference,
    });
    const status = (transfer.data as { status?: string } | undefined)?.status || "pending";
    if (!transfer.status) {
      await postWallet(sql, { userId: context.userId, amountKobo: data.amountKobo, direction: "credit", reason: "cashout-returned", key: `cashout-fail:${reference}`, settled: true });
      await sql`update payouts set status = 'failed' where reference = ${reference}`;
      throw new Error(transfer.message || "Paystack did not send the money.");
    }
    await sql`update payouts set status = ${status} where reference = ${reference}`;
    return { status, reference, accountName, walletKobo: taken.walletKobo };
  });

export const listJobs = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({
    pollingUnitId: z.string().trim().max(40).optional(),
    startsAt: z.string().optional(),
    endsAt: z.string().optional(),
    mode: z.enum(["", "bond", "credit", "ginger"]).optional(),
  }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const member = await memberOf(sql, context.userId);
    if (!member?.ward_id) throw new Error("Register a ward before looking for sponsorships.");
    const unit = data.pollingUnitId || "";
    const window = openWindow(data.startsAt || undefined, data.endsAt || undefined);
    const ranged = Boolean(data.startsAt || data.endsAt);
    const mode = data.mode || "";
    return sql<{
      id: number;
      polling_unit_id: string;
      ward_id: string;
      mode: string;
      amount_kobo: number;
      lock_kobo: number;
      credit_left_kobo: number;
      starts_at: string;
      ends_at: string;
      status: string;
      subscribed: boolean;
      group_name: string;
    }>`select s.id, s.polling_unit_id, s.ward_id, s.mode, s.amount_kobo, s.lock_kobo, s.credit_left_kobo,
      s.starts_at::text as starts_at, s.ends_at::text as ends_at, s.status,
      (sub.user_id is not null) as subscribed, s.group_name
      from sponsorships s
      left join sponsorship_subs sub on sub.sponsorship_id = s.id and sub.user_id = ${context.userId}
      where s.status in ('open', 'locked')
        and s.starts_at < ${window.endsAt} and s.ends_at > ${window.startsAt}
        and (${ranged} or s.ends_at > now())
        and (${unit !== ""} or s.ward_id = ${member.ward_id})
        and (${unit === ""} or s.polling_unit_id = ${unit})
        and (s.group_id is null or s.group_id in (select group_id from user_group_members where user_id = ${context.userId}))
        and (
          (${mode === ""} and s.mode in ('bond', 'locked', 'credit', 'ginger', 'open'))
          or (${mode === "bond"} and s.mode in ('bond', 'locked'))
          or (${mode === "credit"} and s.mode = 'credit')
          or (${mode === "ginger"} and s.mode in ('ginger', 'open'))
        )
      order by s.starts_at asc limit 80`;
  });

export const lockSponsorship = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ sponsorshipId: z.number().int().positive() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const member = await memberOf(sql, context.userId);
    if (!membershipCurrent(member)) throw new Error("A current 2-year membership is required before locking a bond.");
    const rows = await sql<{ lock_kobo: number; ward_id: string; status: string; mode: string; group_id: number | null }>`
      select lock_kobo, ward_id, status, mode, group_id from sponsorships where id = ${data.sponsorshipId}`;
    const offer = rows[0];
    if (!offer || offer.status !== "open" || (offer.mode !== "bond" && offer.mode !== "locked")) {
      throw new Error("That bond is no longer open.");
    }
    if (!member.ward_id || member.ward_id !== offer.ward_id) throw new Error("Only someone registered in that ward can lock it.");
    await assertGroupSeat(sql, context.userId, offer.group_id);
    if (!offer.lock_kobo) throw new Error("This sponsorship does not ask for a deposit.");
    const taken = await sql<{ wallet_kobo: number }>`update members set wallet_kobo = wallet_kobo - ${offer.lock_kobo}
      where user_id = ${context.userId} and wallet_kobo >= ${offer.lock_kobo} returning wallet_kobo`;
    if (!taken[0]) throw new Error("The wallet cannot cover the bond deposit.");
    const won = await sql<{ id: number }>`update sponsorships set status = 'locked', locked_by = ${context.userId}
      where id = ${data.sponsorshipId} and status = 'open' and locked_by is null returning id`;
    if (!won[0]) {
      await sql`update members set wallet_kobo = wallet_kobo + ${offer.lock_kobo} where user_id = ${context.userId}`;
      throw new Error("Someone else already locked that bond.");
    }
    return { ok: true };
  });

export const subscribeSponsorship = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ sponsorshipId: z.number().int().positive() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const member = await memberOf(sql, context.userId);
    if (!membershipCurrent(member)) throw new Error("A current 2-year membership is required before subscribing.");
    const rows = await sql<{ ward_id: string; status: string; mode: string; ends_at: string; group_id: number | null }>`
      select ward_id, status, mode, ends_at::text as ends_at, group_id from sponsorships where id = ${data.sponsorshipId}`;
    const offer = rows[0];
    if (!offer || offer.status !== "open") throw new Error("That sponsorship is no longer open.");
    if (offer.mode === "bond" || offer.mode === "locked") throw new Error("A bond contract is locked with a deposit. It is not a free subscription.");
    if (!member.ward_id || member.ward_id !== offer.ward_id) throw new Error("Only someone registered in that ward can subscribe.");
    await assertGroupSeat(sql, context.userId, offer.group_id);
    if (new Date(offer.ends_at).getTime() <= Date.now()) throw new Error("That window has already ended.");
    await sql`insert into sponsorship_subs (sponsorship_id, user_id) values (${data.sponsorshipId}, ${context.userId})
      on conflict do nothing`;
    return { ok: true };
  });

export const refundUnclaimed = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ sponsorshipId: z.number().int().positive() }))
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql<{
      sponsor_id: string;
      status: string;
      mode: string;
      amount_kobo: number;
      platform_percent: number;
      ends_at: string;
      locked_by: string | null;
    }>`select sponsor_id, status, mode, amount_kobo, platform_percent, ends_at::text as ends_at, locked_by
      from sponsorships where id = ${data.sponsorshipId}`;
    const offer = rows[0];
    if (!offer || offer.sponsor_id !== context.userId) throw new Error("Only the sponsor can take an unused bond back.");
    if (offer.mode !== "bond" && offer.mode !== "locked") throw new Error("Only a bond contract can be refunded this way.");
    if (offer.status !== "open" || offer.locked_by) throw new Error("Someone already signed this bond.");
    if (new Date(offer.ends_at).getTime() > Date.now()) throw new Error("Wait until the window ends.");
    const refund = netOfCut(offer.amount_kobo, offer.platform_percent);
    const claimed = await sql<{ id: number }>`update sponsorships set status = 'refunded' where id = ${data.sponsorshipId} and status = 'open' and locked_by is null returning id`;
    if (!claimed[0]) throw new Error("That bond was already taken.");
    await sql`update members set wallet_kobo = wallet_kobo + ${refund} where user_id = ${offer.sponsor_id}`;
    return { refundKobo: refund };
  });

export async function phoneCall(userId: string, action: string, raw: unknown) {
  const data = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const sql = await getSql();
  if (action === "home") {
    const member = await ensureMember(sql, userId);
    const settings = await settingsOf(sql);
    return {
      member,
      plans: PLANS,
      zones: ZONES.map((zone) => ({ id: zone.id, name: zone.name })),
      onboardingKobo: settings.onboarding_kobo,
      quotes: quotesFor(settings, member?.wallet_kobo ?? 0),
      userGroups: await myGroups(sql, userId),
    };
  }
  if (action === "profile") {
    const parsed = profileInput.parse(data);
    if (!parsed.pollingUnitId.startsWith(`${parsed.wardId}/`)) throw new Error("Polling unit must sit inside the ward.");
    if (parsed.partyCode && !PARTY_CODES.has(parsed.partyCode)) throw new Error("That party is not on the INEC list.");
    if (parsed.partyAgent && !parsed.partyCode) throw new Error("A party agent has to name the party.");
    const email = parsed.email.toLowerCase();
    const agent = Boolean(parsed.partyCode) && parsed.partyAgent;
    await sql`insert into members (user_id, display_name, role, ward_id, polling_unit_id, area_kind, party_code, party_agent, email)
      values (${userId}, ${parsed.displayName}, 'both', ${parsed.wardId}, ${parsed.pollingUnitId}, ${parsed.areaKind}, ${parsed.partyCode}, ${agent}, ${email})
      on conflict (user_id) do update set display_name = excluded.display_name, role = 'both', ward_id = excluded.ward_id,
        polling_unit_id = excluded.polling_unit_id, area_kind = excluded.area_kind, party_code = excluded.party_code,
        party_agent = excluded.party_agent, email = excluded.email`;
    await claimCognitoEmail(sql, userId, email);
    return { ok: true };
  }
  if (action === "banks") return { banks: NIGERIAN_BANKS };
  if (action === "pay") {
    const origin = typeof data.origin === "string" && data.origin.startsWith("https://") ? data.origin : "https://election.relay.invalid";
    return openPayment(userId, payInput.parse({ ...data, origin }));
  }
  if (action === "issue-code") {
    const code = cleanCode(z.string().trim().min(4).max(16).parse(data.code));
    if (!/^[A-Z0-9]{4,12}$/.test(code)) throw new Error("Use 4 to 12 letters or numbers.");
    const buyer = clampBuyer(Math.round(Number(data.buyerPercent ?? 25)));
    const member = await memberOf(sql, userId);
    if (!membershipCurrent(member) || !isResellerPlan(member.plan)) {
      throw new Error("Only Tier 1, Tier 1 Citizens Extra, and Presidential members can issue a reseller code.");
    }
    const active = await sql<{ n: number }>`select count(*)::int as n from reseller_codes where user_id = ${userId} and status = 'active'`;
    if ((active[0]?.n ?? 0) >= 5) throw new Error("Five active codes is the limit.");
    const taken = await sql<{ id: number }>`select id from reseller_codes where code = ${code}`;
    if (taken[0]) throw new Error("That code is already in use. Choose another.");
    await sql`insert into reseller_codes (user_id, code, buyer_percent) values (${userId}, ${code}, ${buyer})`;
    return { code, buyerPercent: buyer, ownerPercent: RESELLER_DISCOUNT - buyer };
  }
  if (action === "my-codes") {
    return {
      codes: await sql<{ id: number; code: string; status: string; people: number; buyer_percent: number; earned_kobo: number }>`
        select c.id, c.code, c.status, c.buyer_percent,
          count(r.id)::int as people,
          coalesce(sum(r.owner_kobo), 0)::int as earned_kobo
        from reseller_codes c
        left join reseller_redemptions r on r.code_id = c.id
        where c.user_id = ${userId}
        group by c.id
        order by c.id desc`,
    };
  }
  if (action === "confirm") {
    const reference = z.string().min(8).max(80).parse(data.reference);
    const owned = await sql<{ user_id: string }>`select user_id from payments where reference = ${reference}`;
    if (!owned[0] || owned[0].user_id !== userId) throw new Error("This payment belongs to another account.");
    const amount = await verifyWithPaystack(reference);
    return applyPayment(sql, reference, amount);
  }
  if (action === "resolve") {
    const bankCode = z.string().trim().min(2).max(10).parse(data.bankCode);
    const accountNumber = z.string().trim().regex(/^\d{10}$/).parse(data.accountNumber);
    const body = await paystackJson(`/bank/resolve?account_number=${accountNumber}&bank_code=${encodeURIComponent(bankCode)}`, "GET");
    const resolved = body.data as { account_name?: string } | undefined;
    if (!body.status || !resolved?.account_name) throw new Error(body.message || "Paystack could not find that account.");
    return { accountName: resolved.account_name };
  }
  if (action === "cashout") {
    return cashOutFor(userId, {
      amountKobo: z.number().int().min(10000).max(50_000_000).parse(data.amountKobo),
      bankCode: z.string().trim().min(2).max(10).parse(data.bankCode),
      accountNumber: z.string().trim().regex(/^\d{10}$/).parse(data.accountNumber),
    });
  }
  if (action === "jobs") {
    const member = await memberOf(sql, userId);
    if (!member?.ward_id) throw new Error("Register a ward before looking for sponsorships.");
    const unit = z.string().trim().max(40).optional().parse(data.pollingUnitId) || "";
    const startsAt = typeof data.startsAt === "string" ? data.startsAt : "";
    const endsAt = typeof data.endsAt === "string" ? data.endsAt : "";
    const mode = z.enum(["", "bond", "credit", "ginger"]).parse(data.mode || "");
    const window = openWindow(startsAt || undefined, endsAt || undefined);
    const ranged = Boolean(startsAt || endsAt);
    return sql<{
      id: number; polling_unit_id: string; mode: string; amount_kobo: number; lock_kobo: number;
      credit_left_kobo: number; starts_at: string; ends_at: string; status: string; subscribed: boolean;
    }>`select s.id, s.polling_unit_id, s.mode, s.amount_kobo, s.lock_kobo, s.credit_left_kobo,
      s.starts_at::text as starts_at, s.ends_at::text as ends_at, s.status,
      (sub.user_id is not null) as subscribed, s.group_name
      from sponsorships s
      left join sponsorship_subs sub on sub.sponsorship_id = s.id and sub.user_id = ${userId}
      where s.status in ('open', 'locked')
        and s.starts_at < ${window.endsAt} and s.ends_at > ${window.startsAt}
        and (${ranged} or s.ends_at > now())
        and (${unit !== ""} or s.ward_id = ${member.ward_id})
        and (${unit === ""} or s.polling_unit_id = ${unit})
        and (s.group_id is null or s.group_id in (select group_id from user_group_members where user_id = ${userId}))
        and (
          (${mode === ""} and s.mode in ('bond', 'locked', 'credit', 'ginger', 'open'))
          or (${mode === "bond"} and s.mode in ('bond', 'locked'))
          or (${mode === "credit"} and s.mode = 'credit')
          or (${mode === "ginger"} and s.mode in ('ginger', 'open'))
        )
      order by s.starts_at asc limit 80`;
  }
  if (action === "lock") {
    const sponsorshipId = z.number().int().positive().parse(data.sponsorshipId);
    const member = await memberOf(sql, userId);
    if (!membershipCurrent(member)) throw new Error("A current 2-year membership is required before locking a bond.");
    const rows = await sql<{ lock_kobo: number; ward_id: string; status: string; mode: string; group_id: number | null }>`
      select lock_kobo, ward_id, status, mode, group_id from sponsorships where id = ${sponsorshipId}`;
    const offer = rows[0];
    if (!offer || offer.status !== "open" || (offer.mode !== "bond" && offer.mode !== "locked")) {
      throw new Error("That bond is no longer open.");
    }
    if (!member.ward_id || member.ward_id !== offer.ward_id) throw new Error("Only someone registered in that ward can lock it.");
    await assertGroupSeat(sql, userId, offer.group_id);
    if (!offer.lock_kobo) throw new Error("This sponsorship does not ask for a deposit.");
    const taken = await sql<{ wallet_kobo: number }>`update members set wallet_kobo = wallet_kobo - ${offer.lock_kobo}
      where user_id = ${userId} and wallet_kobo >= ${offer.lock_kobo} returning wallet_kobo`;
    if (!taken[0]) throw new Error("The wallet cannot cover the bond deposit.");
    const won = await sql<{ id: number }>`update sponsorships set status = 'locked', locked_by = ${userId}
      where id = ${sponsorshipId} and status = 'open' and locked_by is null returning id`;
    if (!won[0]) {
      await sql`update members set wallet_kobo = wallet_kobo + ${offer.lock_kobo} where user_id = ${userId}`;
      throw new Error("Someone else already locked that bond.");
    }
    return { ok: true, walletKobo: Number(taken[0].wallet_kobo) };
  }
  if (action === "subscribe") {
    const sponsorshipId = z.number().int().positive().parse(data.sponsorshipId);
    const member = await memberOf(sql, userId);
    if (!membershipCurrent(member)) throw new Error("A current 2-year membership is required before subscribing.");
    const rows = await sql<{ ward_id: string; status: string; mode: string; ends_at: string; group_id: number | null }>`
      select ward_id, status, mode, ends_at::text as ends_at, group_id from sponsorships where id = ${sponsorshipId}`;
    const offer = rows[0];
    if (!offer || offer.status !== "open") throw new Error("That sponsorship is no longer open.");
    if (offer.mode === "bond" || offer.mode === "locked") throw new Error("A bond contract is locked with a deposit. It is not a free subscription.");
    if (!member.ward_id || member.ward_id !== offer.ward_id) throw new Error("Only someone registered in that ward can subscribe.");
    await assertGroupSeat(sql, userId, offer.group_id);
    if (new Date(offer.ends_at).getTime() <= Date.now()) throw new Error("That window has already ended.");
    await sql`insert into sponsorship_subs (sponsorship_id, user_id) values (${sponsorshipId}, ${userId}) on conflict do nothing`;
    return { ok: true };
  }
  if (action === "create-group") {
    return createGroupFor(userId, groupNameInput.parse(data.name), groupSecretInput.parse(data.secret));
  }
  if (action === "group-name") {
    return { taken: await groupNameTaken(z.string().parse(data.name || "")) };
  }
  if (action === "join-group") {
    return joinGroupFor(userId, groupNameInput.parse(data.name), groupSecretInput.parse(data.secret));
  }
  if (action === "group-feed") return listBroadcastsFor(userId);
  if (action === "group-suggest") return suggestGroups(z.string().trim().max(40).parse(data.query || ""));
  if (action === "group-text") {
    return postTextFor(userId, z.number().int().positive().parse(data.groupId), z.string().trim().min(1).max(1000).parse(data.body));
  }
  if (action === "group-board") return listNotesFor(userId);
  if (action === "group-note") {
    return postNoteFor(userId, z.number().int().positive().parse(data.groupId), z.string().trim().min(1).max(500).parse(data.body));
  }
  if (action === "group-open-video") {
    return openVideoFor(userId, z.number().int().positive().parse(data.groupId), z.number().int().min(GROUP_PURSE_MIN_KOBO).max(50_000_000).parse(data.budgetKobo));
  }
  if (action === "group-watch") {
    return watchBroadcastFor(userId, z.number().int().positive().parse(data.broadcastId), z.number().int().min(1).max(60).parse(data.seconds));
  }
  if (action === "group-reclaim") {
    return reclaimPurseFor(userId, z.number().int().positive().parse(data.broadcastId));
  }
  if (action === "share-video" || action === "share-list" || action === "share-collection") {
    const { phoneShare } = await import("./share");
    return phoneShare(userId, action, data);
  }
  if (action === "quote-hold" || action === "extend-hold") {
    const videoId = z.number().int().positive().parse(data.videoId);
    const days = holdDaysInput.parse(Number(data.days));
    if (action === "quote-hold") return quoteHoldFor(await getSql(), userId, videoId, days);
    return extendHoldFor(userId, videoId, days);
  }
  if (action === "locate") return locateFor(Number(data.lat), Number(data.lng));
  if (action === "search-videos") {
    const videos = await searchVideosFor({
      pollingUnitId: String(data.pollingUnitId || ""),
      startsAt: String(data.startsAt || ""),
      endsAt: String(data.endsAt || ""),
      quality: String(data.quality || ""),
      camera: String(data.camera || ""),
    });
    return { videos };
  }
  throw new Error("Unknown phone action.");
}

async function cashOutFor(userId: string, data: { amountKobo: number; bankCode: string; accountNumber: string }) {
  const sql = await getSql();
  const resolved = await paystackJson(`/bank/resolve?account_number=${data.accountNumber}&bank_code=${encodeURIComponent(data.bankCode)}`, "GET");
  const accountName = (resolved.data as { account_name?: string } | undefined)?.account_name;
  if (!resolved.status || !accountName) throw new Error(resolved.message || "Paystack could not find that account.");
  const settings = await settingsOf(sql);
  const settled = await settledKobo(sql, userId, settings.settlement_days);
  if (data.amountKobo > settled) {
    throw new Error(`Only ₦${Math.floor(settled / 100).toLocaleString("en-NG")} has cleared the ${settings.settlement_days}-day settlement window.`);
  }
  const owed = await liabilityKobo(sql);
  const balance = await paystackJson("/balance", "GET");
  const rows = Array.isArray(balance.data) ? balance.data as { currency?: string; balance?: number }[] : [];
  const naira = rows.find((row) => row.currency === "NGN");
  if (!balance.status || !naira || typeof naira.balance !== "number") {
    throw new Error(balance.message || "Paystack did not report a naira balance.");
  }
  if (naira.balance < owed) {
    throw new Error("Cash out is stopped. Paystack does not cover the wallets and the money still held for sponsorships.");
  }
  const reference = `erl_out_${crypto.randomUUID()}`;
  const taken = await postWallet(sql, {
    userId,
    amountKobo: data.amountKobo,
    direction: "debit",
    reason: "cashout",
    key: `cashout:${reference}`,
    settled: true,
  });
  if (!taken.applied) throw new Error("The wallet does not have that much. The smallest cash out is ₦100.");
  await sql`insert into payouts (user_id, reference, amount_kobo, bank_code, account_number, account_name)
    values (${userId}, ${reference}, ${data.amountKobo}, ${data.bankCode}, ${data.accountNumber}, ${accountName})`;
  const recipient = await paystackJson("/transferrecipient", "POST", {
    type: "nuban",
    name: accountName,
    account_number: data.accountNumber,
    bank_code: data.bankCode,
    currency: "NGN",
  });
  const recipientCode = (recipient.data as { recipient_code?: string } | undefined)?.recipient_code;
  if (!recipient.status || !recipientCode) {
    await postWallet(sql, { userId, amountKobo: data.amountKobo, direction: "credit", reason: "cashout-returned", key: `cashout-return:${reference}`, settled: true });
    await sql`update payouts set status = 'failed' where reference = ${reference}`;
    throw new Error(recipient.message || "Paystack did not accept the bank account.");
  }
  const transfer = await paystackJson("/transfer", "POST", {
    source: "balance",
    amount: data.amountKobo,
    recipient: recipientCode,
    reason: "Election Relay wallet cash out",
    reference,
  });
  const status = (transfer.data as { status?: string } | undefined)?.status || "pending";
  if (!transfer.status) {
    await postWallet(sql, { userId, amountKobo: data.amountKobo, direction: "credit", reason: "cashout-returned", key: `cashout-fail:${reference}`, settled: true });
    await sql`update payouts set status = 'failed' where reference = ${reference}`;
    throw new Error(transfer.message || "Paystack did not send the money.");
  }
  await sql`update payouts set status = ${status} where reference = ${reference}`;
  return { status, reference, accountName, walletKobo: taken.walletKobo };
}
