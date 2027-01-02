import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { Navigate } from "@tanstack/react-router";
import { AccountEntry } from "@/components/account-entry";
import { authEnabled, signOut } from "./client";
import { hasGateSessionMarker } from "./gate-session-marker";
import { resolveSignInGateState } from "./sign-in-gate";
import { useCurrentUser, useCurrentUserState } from "./use-current-user";

const subscribeToNothing = () => () => {};
const noGateSessionOnServer = () => false;

/**
 * Auth state components — plain wrappers around `useCurrentUserState()`.
 *
 * With auth on, visitors are signed out until they authenticate — in the sandbox
 * live preview too, which does real sign-in. The shared dev user appears only
 * when auth is disabled (`VITE_AUTH_ENABLED=false`, the shipped default).
 * While the session is still resolving, gates that care about signed-out state
 * render nothing so there's no signed-out flash on hard reload.
 */

/** Where `RedirectToSignIn` sends signed-out visitors. Create this route. */
export const SIGN_IN_PATH = "/login";

/** Render children only when a user is present (real session, or the disabled-auth dev user). */
export function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useCurrentUserState();
  return user ? <>{children}</> : null;
}

/** Render children only when the visitor is definitely signed out. */
export function SignedOut({ children }: { children: ReactNode }) {
  const { user, isPending } = useCurrentUserState();
  if (isPending || user) return null;
  return <>{children}</>;
}

/** Send a definitely signed-out visitor to the sign-in route. Renders nothing while the session resolves. */
export function RedirectToSignIn() {
  const { user, isPending } = useCurrentUserState();
  if (isPending || user) return null;
  return <Navigate to={SIGN_IN_PATH} />;
}

/**
 * Show `children` when signed in. Render nothing while the session resolves.
 * When signed out, render `fallback` (the account form, unless the caller replaces it).
 */
export function SignInGate({
  children,
  fallback = <AccountEntry />,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { user, isPending } = useCurrentUserState();
  const state = resolveSignInGateState({ isPending, hasUser: Boolean(user) });
  if (state === "pending") return null;
  if (state === "signed_out") return <>{fallback}</>;
  return <>{children}</>;
}

function ChangePassword() {
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="cursor-pointer text-sm underline-offset-4 opacity-70 hover:underline"
      >
        Change password
      </button>
    );
  }
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => void savePassword(event)}>
      <input
        type="password"
        value={currentPassword}
        onChange={(event) => setCurrentPassword(event.target.value)}
        placeholder="Current password"
        autoComplete="current-password"
        required
        className="h-8 rounded-md border border-black/15 bg-transparent px-2 text-sm dark:border-white/20"
      />
      <input
        type="password"
        value={newPassword}
        onChange={(event) => setNewPassword(event.target.value)}
        placeholder="New password"
        autoComplete="new-password"
        required
        minLength={8}
        className="h-8 rounded-md border border-black/15 bg-transparent px-2 text-sm dark:border-white/20"
      />
      <button type="submit" disabled={busy} className="cursor-pointer text-sm underline-offset-4 opacity-70 hover:underline disabled:cursor-wait">
        {busy ? "Saving…" : "Save"}
      </button>
      <button type="button" onClick={() => { setOpen(false); setError(""); setNotice(""); }} className="cursor-pointer text-sm opacity-70 hover:underline">
        Cancel
      </button>
      {error ? <span className="text-xs text-amber">{error}</span> : null}
      {notice ? <span className="text-xs opacity-70">{notice}</span> : null}
    </form>
  );

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (newPassword.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, revokeOtherSessions: true }),
      });
      const body = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) throw new Error(body.message || "The password was not changed.");
      setCurrentPassword("");
      setNewPassword("");
      setNotice("Password saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The password was not changed.");
    } finally {
      setBusy(false);
    }
  }
}

/**
 * Minimal signed-in identity chip + sign-out. Restyle freely (see the
 * `design-ui` skill). Sign-out is only shown when auth is enabled (the
 * disabled-auth dev user has nothing to sign out of) and the session is not
 * gate-materialized — behind the gate the next request signs the viewer
 * straight back in, so a sign-out control there is a broken loop.
 */
export function UserButton() {
  const user = useCurrentUser();
  const [signingOut, setSigningOut] = useState(false);
  const gateSession = useSyncExternalStore(
    subscribeToNothing,
    hasGateSessionMarker,
    noGateSessionOnServer,
  );
  if (!user) return null;
  const label = user.displayName ?? user.primaryEmail ?? "Account";
  return (
    <div className="flex flex-wrap items-center gap-2">
      {user.profileImageUrl ? (
        <img
          src={user.profileImageUrl}
          alt=""
          className="h-8 w-8 rounded-full object-cover"
        />
      ) : (
        <span className="grid h-8 w-8 place-items-center rounded-full bg-black/10 text-sm font-medium dark:bg-white/20">
          {label.charAt(0).toUpperCase()}
        </span>
      )}
      <span className="text-sm font-medium">{label}</span>
      {authEnabled && !gateSession && (
        <>
          <ChangePassword />
          <button
            type="button"
            disabled={signingOut}
            onClick={() => {
              setSigningOut(true);
              void signOut().catch(() => setSigningOut(false));
            }}
            className="cursor-pointer text-sm underline-offset-4 opacity-70 hover:underline disabled:cursor-wait disabled:no-underline"
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </>
      )}
    </div>
  );
}