import { KeyRound, LockKeyhole, LogIn, ShieldCheck } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import type { AccessSource, PublicViewerIdentity } from "./types";

interface AlbumAccessGateProps {
  albumTitle: string;
  unlockedSource?: AccessSource;
  identity?: PublicViewerIdentity;
  loginPath: string;
  returnPath: string;
  accountBusy?: boolean;
  accountError?: string;
  onRetryAccount?: () => void;
  passcodeBusy?: boolean;
  passcodeError?: string;
  onSubmitPasscode: (passcode: string) => Promise<void>;
}

export function AlbumAccessGate({
  albumTitle,
  unlockedSource,
  identity,
  loginPath,
  returnPath,
  accountBusy = false,
  accountError = "",
  onRetryAccount,
  passcodeBusy = false,
  passcodeError = "",
  onSubmitPasscode,
}: AlbumAccessGateProps) {
  const [passcode, setPasscode] = useState("");
  const [showAlternate, setShowAlternate] = useState(!unlockedSource);
  const alternateVisible = !unlockedSource || showAlternate;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const normalized = passcode.trim();
    if (!normalized || passcodeBusy) return;
    await onSubmitPasscode(normalized);
    setPasscode("");
  }

  const returnTo = encodeURIComponent(returnPath);
  const signInHref = `${loginPath}${loginPath.includes("?") ? "&" : "?"}returnTo=${returnTo}`;

  return (
    <section className={`pv2-access-gate ${unlockedSource ? "is-unlocked" : ""}`} aria-labelledby="pv2-access-title">
      <div className="pv2-access-gate__intro">
        {unlockedSource ? <ShieldCheck aria-hidden="true" /> : <LockKeyhole aria-hidden="true" />}
        <div>
          <p className="pv2-eyebrow">{unlockedSource ? "Access confirmed" : "Protected album"}</p>
          <h2 id="pv2-access-title">
            {unlockedSource
              ? `Opened with ${unlockedSource} access`
              : `Enter the passcode for ${albumTitle}`}
          </h2>
          <p>
            {unlockedSource
              ? "Your authorization is held only for this page session."
              : "Use a shared passcode or sign in with an assigned account. Either method can open the album."}
          </p>
        </div>
      </div>

      {accountBusy ? (
        <p className="pv2-access-gate__account-status" role="status">
          <span className="pv2-spinner" aria-hidden="true" />
          Checking your account access…
        </p>
      ) : null}
      {accountError ? (
        <div className="pv2-inline-error" role="alert">
          <p>{accountError} You can still use a passcode below.</p>
          {identity?.signedIn && onRetryAccount ? (
            <button type="button" onClick={onRetryAccount}>
              Check account again
            </button>
          ) : null}
        </div>
      ) : null}

      {unlockedSource && !alternateVisible ? (
        <button
          className="pv2-text-button"
          type="button"
          onClick={() => setShowAlternate(true)}
        >
          <KeyRound aria-hidden="true" />
          Use a different passcode
        </button>
      ) : null}

      {alternateVisible ? (
        <div className="pv2-access-gate__methods">
          <form onSubmit={(event) => void submit(event)}>
            <label className="pv2-field">
              <span>Album passcode</span>
              <input
                type="password"
                value={passcode}
                minLength={6}
                maxLength={256}
                required
                autoComplete="off"
                spellCheck={false}
                disabled={passcodeBusy}
                onChange={(event) => setPasscode(event.target.value)}
              />
            </label>
            <button
              className="pv2-button"
              type="submit"
              disabled={passcodeBusy || passcode.trim().length < 6}
            >
              <KeyRound aria-hidden="true" />
              {passcodeBusy ? "Checking…" : "Open with passcode"}
            </button>
            {passcodeError ? (
              <p className="pv2-inline-error" role="alert">
                {passcodeError}
              </p>
            ) : null}
          </form>
          <div className="pv2-access-gate__divider" aria-hidden="true">
            <span>or</span>
          </div>
          <div className="pv2-access-gate__account">
            <LogIn aria-hidden="true" />
            <h3>{identity?.signedIn ? "Assigned account" : "Have gallery access?"}</h3>
            <p>
              {identity?.signedIn
                ? `Signed in${identity.displayName ? ` as ${identity.displayName}` : ""}. Account access is checked automatically.`
                : "Sign in, then return directly to this album. Your destination is preserved."}
            </p>
            {!identity?.signedIn ? (
              <Link className="pv2-button pv2-button--outline" to={signInHref}>
                Sign in to your account
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
