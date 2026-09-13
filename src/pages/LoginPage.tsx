import { LogIn } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { LoadingState } from "../components/LoadingState";
import { firebaseRuntime } from "../config/firebase";

const localOwnerEmail = import.meta.env.VITE_LOCAL_OWNER_EMAIL?.trim() || "";
const localOwnerPassword = import.meta.env.VITE_LOCAL_OWNER_PASSWORD || "";
const localOwnerAvailable = Boolean(
  firebaseRuntime.emulators && localOwnerEmail && localOwnerPassword,
);

export function LoginPage() {
  const { firebaseUser, profile, isAdmin, loading, login, logout, authError } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const queryReturnTo = new URLSearchParams(location.search).get("returnTo");
  const stateReturnTo = (location.state as { from?: string } | null)?.from;
  const returnTo = safeInternalReturnPath(queryReturnTo) || safeInternalReturnPath(stateReturnTo);

  if (loading) return <LoadingState label="Loading account" />;
  if (firebaseUser && returnTo && (!returnTo.startsWith("/admin") || isAdmin)) {
    return <Navigate to={returnTo} replace />;
  }
  if (isAdmin && !returnTo) return <Navigate to="/admin" replace />;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(email.trim(), password);
      if (returnTo) navigate(returnTo, { replace: true });
    } catch (nextError) {
      console.warn(nextError);
      setError("Email or password is incorrect.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLocalOwnerLogin() {
    setBusy(true);
    setError("");
    try {
      await login(localOwnerEmail, localOwnerPassword);
    } catch (nextError) {
      console.warn(nextError);
      setError("The local owner fixture is not ready. Restart the local gallery command.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-panel">
        <div className="modal-icon">
          <LogIn size={22} />
        </div>
        <h1>{firebaseUser ? "Gallery account" : "Sign in"}</h1>
        <p className="notice">Accounts are invitation-only. Public galleries never require an account.</p>
        {firebaseUser ? (
          <div className="stacked-field">
            <p>
              Signed in as <strong>{profile?.displayName || profile?.email || firebaseUser.email}</strong>.
            </p>
            {!profile ? (
              <p className="warning-text">This account does not have an active gallery profile.</p>
            ) : null}
            <Link className="button full" to="/">Return to gallery</Link>
            <button className="button ghost full" type="button" onClick={() => void logout()}>
              Sign out
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
          <label className="stacked-field">
            <span>Email</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label className="stacked-field">
            <span>Password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {error || authError ? <p className="error-text">{error || authError}</p> : null}
          <button className="button primary full" type="submit" disabled={busy}>
            {busy ? "Signing in..." : "Sign in"}
          </button>
          {localOwnerAvailable ? (
            <button
              className="button ghost full"
              type="button"
              disabled={busy}
              onClick={() => void handleLocalOwnerLogin()}
            >
              Continue as local owner
            </button>
          ) : null}
          </form>
        )}
      </section>
    </main>
  );
}

function safeInternalReturnPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "";
  try {
    const parsed = new URL(value, window.location.origin);
    if (parsed.origin !== window.location.origin) return "";
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "";
  }
}
