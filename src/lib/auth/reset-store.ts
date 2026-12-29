type StagedReset = { token: string; mailed: boolean };

const bagKey = Symbol.for("election-relay.password-reset");

function bag(): Map<string, StagedReset> {
  const host = globalThis as typeof globalThis & { [bagKey]?: Map<string, StagedReset> };
  if (!host[bagKey]) host[bagKey] = new Map();
  return host[bagKey];
}

export function stageReset(email: string, token: string, mailed: boolean) {
  bag().set(email.trim().toLowerCase(), { token, mailed });
}

export function takeReset(email: string): StagedReset | null {
  const key = email.trim().toLowerCase();
  const row = bag().get(key) ?? null;
  bag().delete(key);
  return row;
}

export async function mailReset(email: string, url: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return false;
  const from = process.env.RESET_FROM_EMAIL?.trim() || "Election Relay <onboarding@resend.dev>";
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [email],
      subject: "Reset your Election Relay password",
      text: `Choose a new password:\n${url}\n\nThe link expires in one hour. If you did not ask for this, ignore it.`,
    }),
  });
  return response.ok;
}
