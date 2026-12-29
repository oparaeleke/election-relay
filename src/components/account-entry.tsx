import { useState, type FormEvent } from "react";
import { registerWithEmail, signIn, signInWithEmail } from "@/lib/auth/client";
import { SIGN_IN_BUTTONS } from "@/lib/auth/providers";
import { PARTIES } from "@/lib/relay/parties";

const fieldClass = "mt-1 h-11 w-full rounded-md border border-line bg-surface px-3 text-sm text-fg";
const primaryClass = "h-11 rounded-md bg-amber text-sm text-ink";
const tabOn = "h-11 rounded-md bg-amber text-sm text-ink";
const tabOff = "h-11 rounded-md border border-line bg-surface text-sm text-fg";

export function AccountEntry() {
  const [mode, setMode] = useState<"register" | "sign-in" | "forgot">("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [declareParty, setDeclareParty] = useState("no");
  const [party, setParty] = useState("");
  const [agent, setAgent] = useState("no");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (mode === "register" && password.length < 8) {
      setError("Use at least 8 characters for the password.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "forgot") {
        const response = await fetch("/api/password-reset", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(resetToken ? { token: resetToken, password } : { email: email.trim() }),
        });
        const body = (await response.json()) as { ok?: boolean; error?: string; mailed?: boolean; token?: string | null };
        if (!response.ok || !body.ok) throw new Error(body.error || "The reset did not start.");
        if (resetToken) {
          setNotice("Password saved. Sign in with the new one.");
          setResetToken("");
          setPassword("");
          setMode("sign-in");
        } else if (body.token) {
          setResetToken(body.token);
          setPassword("");
          setNotice("Mail is not connected on this server. Choose a new password here.");
        } else {
          setNotice(body.mailed ? "Check that email for the reset link." : "If that email has an account, the reset link is on its way.");
        }
        setBusy(false);
        return;
      }
      if (mode === "register") {
        await registerWithEmail({ name: name.trim(), email: email.trim(), password });
      } else {
        await signInWithEmail({ email: email.trim(), password });
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That did not work.");
      setBusy(false);
    }
  }

  return (
    <div className="mt-8">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={mode === "sign-in" || mode === "forgot" ? tabOn : tabOff} onClick={() => { setMode("sign-in"); setError(""); setNotice(""); setResetToken(""); }}>Sign in</button>
        <button type="button" className={mode === "register" ? tabOn : tabOff} onClick={() => { setMode("register"); setError(""); setNotice(""); setResetToken(""); }}>Register</button>
      </div>
      <form onSubmit={(event) => void submit(event)} className="mt-4 flex flex-col gap-3">
        {mode === "sign-in" ? (
          <>
            <h2 className="font-display text-2xl">Sign in</h2>
            <p className="text-sm text-muted">Use the email and password from the account you already created.</p>
          </>
        ) : mode === "forgot" ? (
          <>
            <h2 className="font-display text-2xl">Forgot your password?</h2>
            <p className="text-sm text-muted">
              {resetToken
                ? "Choose a new password for this email. It replaces the old one."
                : "Enter the email on the account. If mail is connected, the reset link goes there."}
            </p>
          </>
        ) : (
          <>
            <h2 className="font-display text-2xl">Create an account</h2>
            <p className="text-xs tracking-widest text-amber">REGISTRATION</p>
            <p className="text-sm text-muted">The name, password, and party question are under this title.</p>
          </>
        )}
        {mode === "register" ? (
          <label className="text-xs text-muted">
            Name
            <input className={fieldClass} value={name} onChange={(event) => setName(event.target.value)} required autoComplete="name" />
          </label>
        ) : null}
        {mode === "forgot" && resetToken ? null : (
          <label className="text-xs text-muted">
            Email
            <input className={fieldClass} type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" />
          </label>
        )}
        {mode === "forgot" && !resetToken ? null : (
          <label className="text-xs text-muted">
            Password
            <input className={fieldClass} type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={mode === "register" ? 8 : undefined} autoComplete={mode === "sign-in" ? "current-password" : "new-password"} />
          </label>
        )}
        {mode === "register" ? (
          <fieldset className="grid gap-2 border-t border-line pt-3">
            <legend className="text-xs text-muted">Do you want to Indicate your Party Affiliation?</legend>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="reg-party" checked={declareParty === "yes"} onChange={() => setDeclareParty("yes")} /> Yes</label>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="reg-party" checked={declareParty === "no"} onChange={() => { setDeclareParty("no"); setParty(""); setAgent("no"); }} /> No</label>
            {declareParty === "yes" ? (
              <>
                <label className="text-xs text-muted">
                  Party
                  <select className={fieldClass} value={party} onChange={(event) => setParty(event.target.value)} required>
                    <option value="">Select a party</option>
                    {PARTIES.map(([code, label]) => <option key={code} value={code}>{label} ({code})</option>)}
                  </select>
                </label>
                <p className="text-xs text-muted">Are you a party Agent on ground?</p>
                <label className="flex items-center gap-2 text-sm"><input type="radio" name="reg-agent" checked={agent === "yes"} onChange={() => setAgent("yes")} /> Yes</label>
                <label className="flex items-center gap-2 text-sm"><input type="radio" name="reg-agent" checked={agent === "no"} onChange={() => setAgent("no")} /> No</label>
              </>
            ) : null}
          </fieldset>
        ) : null}
        {error ? <p className="text-sm text-amber">{error}</p> : null}
        {notice ? <p className="text-sm text-muted">{notice}</p> : null}
        <button type="submit" className={primaryClass} disabled={busy}>
          {busy ? "Please wait…" : mode === "register" ? "Create account" : mode === "forgot" ? (resetToken ? "Save password" : "Send reset link") : "Sign in with email"}
        </button>
        {mode === "sign-in" ? (
          <button type="button" className="text-left text-xs text-amber" onClick={() => { setMode("forgot"); setError(""); setNotice(""); setResetToken(""); }}>
            Forgot your password?
          </button>
        ) : null}
      </form>
      <p className="mb-2 mt-6 text-xs tracking-widest text-muted">OR CONTINUE WITH</p>
      <div className="flex flex-col gap-2">
        {SIGN_IN_BUTTONS.map((provider) => (
          <button
            key={provider.providerId}
            type="button"
            className={primaryClass}
            onClick={() => {
              setError("");
              void signIn(provider.providerId, { callbackURL: "/" }).catch((reason: unknown) => {
                const message = reason instanceof Error ? reason.message : "Sign-in failed.";
                setError(
                  provider.providerId === "google" && /not found|client id/i.test(message)
                    ? "Google sign-in needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server."
                    : provider.providerId === "facebook" && /not found|client id/i.test(message)
                      ? "Facebook Login needs FACEBOOK_CLIENT_ID and FACEBOOK_CLIENT_SECRET on the server."
                      : message,
                );
              });
            }}
          >
            Continue with {provider.label}
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">Google opens Google sign-in. Facebook opens Facebook Login. YouTube uses a Google account through the shared service. Apple, Instagram, and TikTok use that same service.</p>
    </div>
  );
}
