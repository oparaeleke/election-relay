import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { takeReset } from "@/lib/auth/reset-store";

export const Route = createFileRoute("/api/password-reset")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = (await request.json().catch(() => ({}))) as { email?: string; token?: string; password?: string };
        const email = String(body.email || "").trim().toLowerCase();
        const token = String(body.token || "").trim();
        const password = String(body.password || "");
        try {
          if (token) {
            if (password.length < 8) return Response.json({ ok: false, error: "Use at least 8 characters for the password." }, { status: 400 });
            await auth.api.resetPassword({ body: { token, newPassword: password } });
            return Response.json({ ok: true });
          }
          if (!email.includes("@")) return Response.json({ ok: false, error: "Enter the email on the account." }, { status: 400 });
          const origin = new URL(request.url).origin;
          await auth.api.requestPasswordReset({
            body: { email, redirectTo: `${origin}/reset` },
            headers: request.headers,
          });
          const staged = takeReset(email);
          return Response.json({
            ok: true,
            mailed: staged?.mailed ?? false,
            token: staged && !staged.mailed ? staged.token : null,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "The password was not reset.";
          return Response.json({ ok: false, error: message }, { status: 400 });
        }
      },
    },
  },
});
