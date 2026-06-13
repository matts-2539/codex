import { LogIn } from "lucide-react";
import { FormEvent, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { LoadingState } from "../components/LoadingState";

export function LoginPage() {
  const { firebaseUser, isAdmin, loading, login, authError } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || "/admin";

  if (loading) return <LoadingState label="Loading account" />;
  if (isAdmin) return <Navigate to={from} replace />;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(email.trim(), password);
      navigate(from, { replace: true });
    } catch (nextError) {
      console.warn(nextError);
      setError("Email or password is incorrect.");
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
        <h1>Owner Login</h1>
        <p className="notice">Accounts are owner-created. You do not need an account to download public galleries.</p>
        {firebaseUser && !isAdmin ? (
          <p className="warning-text">This account is signed in but does not have dashboard access.</p>
        ) : null}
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
        </form>
      </section>
    </main>
  );
}
