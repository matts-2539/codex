import { KeyRound, Plus, Trash2 } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { ConfirmModal } from "../components/ConfirmModal";
import {
  createAlbumPasscode,
  deleteAlbumPasscode,
  setAlbumPasscodeActive,
} from "../services/callables";
import { listenAlbumPasscodes } from "../services/galleryService";
import type { Album, PasscodeSummary } from "../types";

export function PasscodeManager({ album }: { album: Album | null }) {
  const [passcodes, setPasscodes] = useState<PasscodeSummary[]>([]);
  const [label, setLabel] = useState("");
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PasscodeSummary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!album) {
      setPasscodes([]);
      return;
    }
    return listenAlbumPasscodes(album.id, setPasscodes, () => setError("Passcodes could not be loaded."));
  }, [album]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!album) return;
    setBusy(true);
    setError("");
    try {
      await createAlbumPasscode(album.id, label.trim() || "Album access", passcode.trim());
      setLabel("");
      setPasscode("");
    } catch (nextError) {
      console.warn(nextError);
      setError("Passcode could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function removePasscode() {
    if (!album || !deleteTarget) return;
    setBusy(true);
    try {
      await deleteAlbumPasscode(album.id, deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  }

  if (!album) {
    return <p className="muted-text">Select an album to manage passcodes.</p>;
  }

  const hasActivePasscode = passcodes.some((item) => item.active);

  return (
    <div className="nested-panel">
      <div className="panel-title-row">
        <h3>
          <KeyRound size={18} />
          Passcodes
        </h3>
      </div>
      {album.visibility === "public" ? (
        <p className="muted-text">This album is public. Its passcodes apply only when visibility is locked/private.</p>
      ) : !hasActivePasscode ? (
        <p className="warning-text">
          This locked album has no active password yet. Guests cannot open it until you add one here.
        </p>
      ) : null}
      <form className="inline-form" onSubmit={submit}>
        <label className="stacked-field compact">
          <span>Password label</span>
          <input placeholder="Album access" value={label} onChange={(event) => setLabel(event.target.value)} />
        </label>
        <label className="stacked-field compact">
          <span>New password</span>
          <input
            placeholder="At least 6 characters"
            type="password"
            minLength={6}
            value={passcode}
            onChange={(event) => setPasscode(event.target.value)}
            required
          />
        </label>
        <button className="button" type="submit" disabled={busy}>
          <Plus size={16} />
          Add
        </button>
      </form>
      {error ? <p className="error-text">{error}</p> : null}
      <div className="compact-list">
        {passcodes.map((item) => (
          <article key={item.id}>
            <span>
              <strong>{item.label}</strong>
              <small>{item.active ? "Active" : "Paused"}</small>
            </span>
            <div className="row-actions">
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={item.active}
                  onChange={(event) => void setAlbumPasscodeActive(album.id, item.id, event.target.checked)}
                />
                <span />
              </label>
              <button className="icon-button danger-text" type="button" onClick={() => setDeleteTarget(item)}>
                <Trash2 size={17} />
              </button>
            </div>
          </article>
        ))}
      </div>
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete passcode?"
        body="This immediately removes that passcode from the album. Existing short-lived links will still expire quickly."
        confirmLabel="Delete"
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={removePasscode}
      />
    </div>
  );
}
