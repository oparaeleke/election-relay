import { createFileRoute } from "@tanstack/react-router";
import { AccountEntry } from "@/components/account-entry";
import { authEnabled } from "@/lib/auth/client";

export const Route = createFileRoute("/login")({ component: Login });

function Login() {
  return (
    <main className="grid min-h-screen place-items-center bg-bg px-6 py-16 text-fg">
      <div className="w-full max-w-sm">
        <p className="text-xs tracking-widest text-amber">ELECTION RELAY</p>
        <p className="mt-2 text-sm text-muted">
          Staff and field accounts use the same registration. Payment and the control panel stay behind it.
        </p>
        {authEnabled ? <AccountEntry /> : <p className="mt-6 text-sm text-muted">Sign-in is disabled.</p>}
      </div>
    </main>
  );
}
