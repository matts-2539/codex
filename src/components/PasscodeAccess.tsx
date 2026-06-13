import { KeyRound } from "lucide-react";
import { useState } from "react";

export function PasscodeAccess({
  initialCode = "",
  busy,
  error,
  onSubmit,
}: {
  initialCode?: string;
  busy: boolean;
  error: string;
  onSubmit: (passcode: string) => Promise<void>;
}) {
  const [passcode, setPasscode] = useState(initialCode);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSubmit(passcode);
  }

  return (
    <form className="access-panel" onSubmit={handleSubmit}>
      <div className="modal-icon">
        <KeyRound size={22} />
      </div>
      <h2>Album Access</h2>
      <p>Enter the album password supplied by the photographer.</p>
      <label className="stacked-field">
        <span>Album password</span>
        <input
          type="password"
          autoComplete="one-time-code"
          autoFocus
          value={passcode}
          onChange={(event) => setPasscode(event.target.value)}
          required
        />
      </label>
      {error ? <p className="error-text">{error}</p> : null}
      <button className="button primary" type="submit" disabled={busy || passcode.trim().length === 0}>
        {busy ? "Checking..." : "Open locked album"}
      </button>
    </form>
  );
}
