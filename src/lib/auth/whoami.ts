import { createServerFn } from "@tanstack/react-start";

export const whoAmI = createServerFn({ method: "GET" }).handler(async () => {
  const { authConfigured } = await import("@/lib/auth/server");
  if (!authConfigured) return { signedIn: true };
  const { getSessionUser } = await import("@/lib/auth/verify.server");
  const user = await getSessionUser();
  return { signedIn: Boolean(user) };
});
