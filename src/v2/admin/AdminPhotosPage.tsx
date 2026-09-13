import {
  Image,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  clearAdminAlbumCover,
  deleteAdminPhoto,
  listAdminAlbums,
  listAdminPhotos,
  restoreAdminPhoto,
  retryPhotoProcessing,
  setAdminAlbumCoverFromPhoto,
  updateAdminPhoto,
  type AdminPhoto,
} from "./adminApi";
import { AdminDialog } from "./AdminDialog";
import { useAdminResource } from "./useAdminResource";

interface PhotoDraft {
  alt: string;
  caption: string;
  credit: string;
  order: number;
  displayRole: AdminPhoto["displayRole"];
  focalX: number;
  focalY: number;
}

type PhotoAction =
  | "save"
  | "cover"
  | "clear-cover"
  | "retry"
  | "delete"
  | "restore";

export function AdminPhotosPage() {
  const albumsResource = useAdminResource(() => listAdminAlbums(false));
  const [selectedAlbumId, setSelectedAlbumId] = useState("");
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<Record<string, PhotoDraft>>({});
  const [busyKey, setBusyKey] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AdminPhoto | null>(null);
  const albums = albumsResource.data?.albums || [];
  const selectedAlbum =
    albums.find((album) => album.id === selectedAlbumId) ||
    albums[0] ||
    null;
  const albumId = selectedAlbum?.id || "";
  const photosResource = useAdminResource(
    () =>
      albumId
        ? listAdminPhotos(albumId, includeDeleted)
        : Promise.resolve({ albumId: "", photos: [] }),
    [albumId, includeDeleted],
  );
  const photos = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return photosResource.data?.photos || [];
    return (photosResource.data?.photos || []).filter((photo) =>
      [photo.displayName, photo.alt, photo.caption, photo.credit, photo.status].some((value) =>
        value.toLocaleLowerCase().includes(normalized),
      ),
    );
  }, [photosResource.data?.photos, query]);

  function actionKey(photoId: string, action: PhotoAction) {
    return `${photoId}:${action}`;
  }

  function initialDraft(photo: AdminPhoto): PhotoDraft {
    return {
      alt: photo.alt,
      caption: photo.caption,
      credit: photo.credit,
      order: photo.order,
      displayRole: photo.displayRole,
      focalX: Math.round((photo.focalPoint?.x ?? 0.5) * 100),
      focalY: Math.round((photo.focalPoint?.y ?? 0.5) * 100),
    };
  }

  function draftFor(photo: AdminPhoto): PhotoDraft {
    return drafts[photo.id] || initialDraft(photo);
  }

  function updateDraft(photo: AdminPhoto, patch: Partial<PhotoDraft>) {
    setDrafts((current) => ({
      ...current,
      [photo.id]: { ...(current[photo.id] || initialDraft(photo)), ...patch },
    }));
  }

  function draftChanged(photo: AdminPhoto, draft: PhotoDraft) {
    return (
      draft.alt !== photo.alt ||
      draft.caption !== photo.caption ||
      draft.credit !== photo.credit ||
      draft.order !== photo.order ||
      draft.displayRole !== photo.displayRole ||
      draft.focalX !== Math.round((photo.focalPoint?.x ?? 0.5) * 100) ||
      draft.focalY !== Math.round((photo.focalPoint?.y ?? 0.5) * 100)
    );
  }

  async function mutate(
    photo: AdminPhoto,
    action: PhotoAction,
    operation: () => Promise<unknown>,
    success: string,
  ) {
    const key = actionKey(photo.id, action);
    setBusyKey(key);
    setError("");
    setMessage("");
    try {
      await operation();
      await Promise.all([photosResource.reload(), albumsResource.reload()]);
      setMessage(success);
    } catch (nextError) {
      setError(
        nextError instanceof Error
          ? nextError.message
          : "The photograph could not be updated.",
      );
    } finally {
      setBusyKey("");
    }
  }

  async function save(photo: AdminPhoto) {
    const draft = draftFor(photo);
    await mutate(
      photo,
      "save",
      () =>
        updateAdminPhoto(photo.albumId, photo.id, {
          alt: draft.alt.trim(),
          caption: draft.caption.trim(),
          credit: draft.credit.trim(),
          order: draft.order,
          displayRole: draft.displayRole,
          focalPoint: {
            x: Math.max(0, Math.min(100, draft.focalX)) / 100,
            y: Math.max(0, Math.min(100, draft.focalY)) / 100,
          },
        }),
      `Saved metadata for ${photo.displayName}.`,
    );
  }

  async function toggleDownload(photo: AdminPhoto, enabled: boolean) {
    await mutate(
      photo,
      "save",
      () =>
        updateAdminPhoto(photo.albumId, photo.id, {
          downloadEnabled: enabled,
        }),
      `${enabled ? "Enabled" : "Disabled"} original download for ${photo.displayName}.`,
    );
  }

  async function makeCover(photo: AdminPhoto) {
    await mutate(
      photo,
      "cover",
      () => setAdminAlbumCoverFromPhoto(photo.albumId, photo.id),
      `${photo.displayName} is now the album cover. Public visibility was not changed.`,
    );
  }

  async function clearCover(photo: AdminPhoto) {
    await mutate(
      photo,
      "clear-cover",
      () => clearAdminAlbumCover(photo.albumId),
      "The album cover was cleared.",
    );
  }

  async function retry(photo: AdminPhoto) {
    await mutate(
      photo,
      "retry",
      () => retryPhotoProcessing(photo.albumId, photo.id),
      `Preview processing completed for ${photo.displayName}.`,
    );
  }

  async function remove() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    await mutate(
      target,
      "delete",
      () => deleteAdminPhoto(target.albumId, target.id),
      `${target.displayName} moved to recoverable deletion.`,
    );
    setDeleteTarget(null);
  }

  async function restore(photo: AdminPhoto) {
    await mutate(
      photo,
      "restore",
      () => restoreAdminPhoto(photo.albumId, photo.id),
      `${photo.displayName} was restored.`,
    );
  }

  const loading = albumsResource.loading || photosResource.loading;

  return (
    <div className="v2-admin-page">
      <header className="v2-admin-page-header">
        <div>
          <p className="section-kicker">Album-bound media</p>
          <h1>Photographs</h1>
          <p>
            Review previews, accessibility text, download policy, cover state,
            processing failures, and recoverable deletion for one album at a
            time.
          </p>
        </div>
        <button
          className="button ghost"
          type="button"
          disabled={photosResource.refreshing || !albumId}
          onClick={() => void photosResource.reload()}
        >
          <RefreshCw size={16} aria-hidden="true" />
          {photosResource.refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      {error || albumsResource.error || photosResource.error ? (
        <p className="v2-admin-error" role="alert">
          {error || albumsResource.error || photosResource.error}
        </p>
      ) : null}
      {message ? (
        <p className="v2-admin-success" role="status">
          {message}
        </p>
      ) : null}

      <section className="v2-admin-card v2-photo-toolbar">
        <label>
          <span>Album</span>
          <select
            value={albumId}
            disabled={albums.length === 0}
            onChange={(event) => {
              setSelectedAlbumId(event.target.value);
              setDrafts({});
              setError("");
              setMessage("");
            }}
          >
            {albums.map((album) => (
              <option key={album.id} value={album.id}>
                {album.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Find in this album</span>
          <span className="v2-input-with-icon">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder="Filename, alt text, or status"
              onChange={(event) => setQuery(event.target.value)}
            />
          </span>
        </label>
        <label className="v2-check-row">
          <input
            type="checkbox"
            checked={includeDeleted}
            onChange={(event) => setIncludeDeleted(event.target.checked)}
          />
          <span>Show recoverable deletions</span>
        </label>
      </section>

      {loading ? (
        <div className="v2-admin-state" role="status">
          Loading photographs…
        </div>
      ) : albums.length === 0 ? (
        <section className="v2-admin-card v2-admin-empty">
          Create an album before managing photographs.
        </section>
      ) : photos.length === 0 ? (
        <section className="v2-admin-card v2-admin-empty">
          {query
            ? "No photographs match this search."
            : "This album has no photographs in the selected state."}
        </section>
      ) : (
        <section className="v2-photo-admin-grid" aria-label="Album photographs">
          {photos.map((photo) => {
            const disabled = busyKey.startsWith(`${photo.id}:`);
            const draft = draftFor(photo);
            const changed = draftChanged(photo, draft);
            return (
              <article
                className={`v2-photo-admin-card${photo.deletedAt ? " is-deleted" : ""}`}
                key={`${photo.albumId}:${photo.id}`}
              >
                <div className="v2-photo-admin-preview">
                  {photo.previewUrl ? (
                    <img
                      src={photo.previewUrl}
                      alt={photo.alt || ""}
                      style={{ objectPosition: `${draft.focalX}% ${draft.focalY}%` }}
                    />
                  ) : (
                    <span>
                      <Image size={28} aria-hidden="true" />
                      Preview unavailable
                    </span>
                  )}
                  <div className="v2-photo-badges">
                    <span className={`is-${photo.status}`}>{photo.status}</span>
                    {photo.isCover ? <span className="is-cover">Cover</span> : null}
                  </div>
                </div>
                <div className="v2-photo-admin-body">
                  <div>
                    <strong title={photo.displayName}>{photo.displayName}</strong>
                    <span>
                      {photo.width && photo.height
                        ? `${photo.width} × ${photo.height}`
                        : "Dimensions unavailable"}{" "}
                      · {formatBytes(photo.size)}
                    </span>
                  </div>
                  <label>
                    <span>Alternative text</span>
                    <textarea
                      rows={3}
                      maxLength={300}
                      value={draft.alt}
                      disabled={Boolean(photo.deletedAt) || disabled}
                      onChange={(event) => updateDraft(photo, { alt: event.target.value })}
                    />
                  </label>
                  <label>
                    <span>Public caption</span>
                    <textarea
                      rows={2}
                      maxLength={1000}
                      value={draft.caption}
                      disabled={Boolean(photo.deletedAt) || disabled}
                      placeholder="Optional. Leave blank instead of using filler copy."
                      onChange={(event) => updateDraft(photo, { caption: event.target.value })}
                    />
                  </label>
                  <label>
                    <span>Credit</span>
                    <input
                      maxLength={300}
                      value={draft.credit}
                      disabled={Boolean(photo.deletedAt) || disabled}
                      placeholder="Optional"
                      onChange={(event) => updateDraft(photo, { credit: event.target.value })}
                    />
                  </label>
                  <div className="v2-field-grid">
                    <label>
                      <span>Sequence order</span>
                      <input
                        type="number"
                        min={0}
                        max={1000000}
                        value={draft.order}
                        disabled={Boolean(photo.deletedAt) || disabled}
                        onChange={(event) => updateDraft(photo, { order: Number(event.target.value) })}
                      />
                    </label>
                    <label>
                      <span>Editorial role</span>
                      <select
                        value={draft.displayRole}
                        disabled={Boolean(photo.deletedAt) || disabled}
                        onChange={(event) =>
                          updateDraft(photo, {
                            displayRole: event.target.value as PhotoDraft["displayRole"],
                          })
                        }
                      >
                        <option value="auto">Automatic from image ratio</option>
                        <option value="full">Full bleed</option>
                        <option value="wide">Wide</option>
                        <option value="inset">Inset</option>
                        <option value="pair">Pair</option>
                      </select>
                    </label>
                    <label>
                      <span>Horizontal focal point · {draft.focalX}%</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={draft.focalX}
                        disabled={Boolean(photo.deletedAt) || disabled}
                        onChange={(event) => updateDraft(photo, { focalX: Number(event.target.value) })}
                      />
                    </label>
                    <label>
                      <span>Vertical focal point · {draft.focalY}%</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={draft.focalY}
                        disabled={Boolean(photo.deletedAt) || disabled}
                        onChange={(event) => updateDraft(photo, { focalY: Number(event.target.value) })}
                      />
                    </label>
                  </div>
                  <label className="v2-check-row">
                    <input
                      type="checkbox"
                      checked={photo.downloadEnabled}
                      disabled={Boolean(photo.deletedAt) || disabled}
                      onChange={(event) =>
                        void toggleDownload(photo, event.target.checked)
                      }
                    />
                    <span>Allow original download when album policy allows</span>
                  </label>
                  {photo.error ? (
                    <small className="danger-text" role="alert">
                      {photo.error}
                    </small>
                  ) : null}
                  {photo.deletedAt ? (
                    <small>
                      Recoverable until {formatDate(photo.recoverableUntil)}
                    </small>
                  ) : null}
                  <div className="v2-photo-admin-actions">
                    {photo.deletedAt ? (
                      <button
                        className="button"
                        type="button"
                        disabled={disabled}
                        onClick={() => void restore(photo)}
                      >
                        <RotateCcw size={15} aria-hidden="true" />
                        Restore
                      </button>
                    ) : (
                      <>
                        <button
                          className="button"
                          type="button"
                          disabled={disabled || !changed}
                          onClick={() => void save(photo)}
                        >
                          <Save size={15} aria-hidden="true" />
                          Save presentation
                        </button>
                        {photo.status === "failed" ? (
                          <button
                            className="button"
                            type="button"
                            disabled={disabled}
                            onClick={() => void retry(photo)}
                          >
                            <RotateCcw size={15} aria-hidden="true" />
                            Retry preview
                          </button>
                        ) : null}
                        {photo.isCover ? (
                          <button
                            className="button"
                            type="button"
                            disabled={disabled}
                            onClick={() => void clearCover(photo)}
                          >
                            <X size={15} aria-hidden="true" />
                            Clear cover
                          </button>
                        ) : (
                          <button
                            className="button"
                            type="button"
                            disabled={disabled || photo.status !== "ready"}
                            onClick={() => void makeCover(photo)}
                          >
                            <Star size={15} aria-hidden="true" />
                            Use as cover
                          </button>
                        )}
                        <button
                          className="button danger"
                          type="button"
                          disabled={disabled}
                          onClick={() => setDeleteTarget(photo)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      <AdminDialog
        open={Boolean(deleteTarget)}
        title="Move this photograph to recoverable deletion?"
        busy={
          deleteTarget
            ? busyKey === actionKey(deleteTarget.id, "delete")
            : false
        }
        confirmLabel="Delete photograph"
        onClose={() => setDeleteTarget(null)}
        onConfirm={remove}
      >
        <p>
          <strong>{deleteTarget?.displayName}</strong> will be removed from{" "}
          <strong>{selectedAlbum?.title}</strong> immediately. Its original,
          previews, and metadata remain recoverable for 30 days.
        </p>
        {deleteTarget?.isCover ? (
          <p>The album cover reference will also be cleared.</p>
        ) : null}
      </AdminDialog>
    </div>
  );
}

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "size unavailable";
  const units = ["B", "KiB", "MiB", "GiB"];
  const order = Math.min(
    Math.floor(Math.log(value) / Math.log(1024)),
    units.length - 1,
  );
  return `${(value / 1024 ** order).toFixed(order === 0 ? 0 : 1)} ${units[order]}`;
}

function formatDate(value?: number) {
  if (!value || !Number.isFinite(value)) return "the end of the recovery window";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
