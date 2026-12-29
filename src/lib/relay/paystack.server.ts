import { createHmac } from "node:crypto";
import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { applyVerifiedPayment } from "@/lib/relay/payments";

export async function confirmPaystackWebhook(raw: string, signature: string) {
  const secret = env("PAYSTACK_SECRET_KEY");
  if (!secret) return false;
  const expected = createHmac("sha512", secret).update(raw).digest("hex");
  if (expected !== signature) return false;
  const event = JSON.parse(raw) as { event?: string; data?: { reference?: string; amount?: number; status?: string } };
  if (event.event !== "charge.success" || event.data?.status !== "success" || !event.data.reference || !event.data.amount) {
    return true;
  }
  const sql = await getSql();
  await applyVerifiedPayment(sql, event.data.reference, event.data.amount);
  return true;
}
