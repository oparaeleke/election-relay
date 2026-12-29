import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";

export const Route = createFileRoute("/reset")({
  component: ResetPassword,
});

const fieldClass = "mt-1 h-11 w-full rounded-md border border-line bg-surface px-3 text-sm text-fg";
const primaryClass = "h-11 rounded-md bg-amber text-sm text-ink";

function ResetPassword() {
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setToken(params.get("token") ?? "");
    if (params.get("error") === "INVALID_TOKEN") setError("That reset link has expired. Ask for a new one.");
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!token) {
      setError("This page needs the reset link from Forgot your password?");
      return;
    }
    if (password.length < 8) {
      setError("Use at least 8 characters for the password.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/password-reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const body = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !body.ok) throw new Error(body.error || "The password was not changed.");
      setDone(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The password was not changed.");
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-bg px-6 py-16 text-fg">
      <div className="w-full max-w-sm">
        <p className="text-xs tracking-widest text-amber">ELECTION RELAY</p>
        <h1 className="mt-3 font-display text-3xl">Choose a new password</h1>
        {done ? (
          <p className="mt-4 text-sm text-muted">
            The password is saved. <Link to="/" className="text-amber">Sign in</Link>
          </p>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="mt-6 flex flex-col gap-3">
            <label className="text-xs text-muted">
              New password
              <input className={fieldClass} type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} autoComplete="new-password" />
            </label>
            {error ? <p className="text-sm text-amber">{error}</p> : null}
            <button type="submit" className={primaryClass} disabled={busy}>{busy ? "Please wait…" : "Save password"}</button>
          </form>
        )}
      </div>
    </main>
  );
}
