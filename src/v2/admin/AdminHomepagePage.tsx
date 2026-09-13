import { ArrowDown, ArrowUp, ImagePlus, RotateCcw, Trash2, UploadCloud } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { AdminDialog } from "./AdminDialog";
import {
  beginAdminUpload,
  deleteHomepageMedia,
  finalizeAdminUpload,
  listHomepageMedia,
  restoreHomepageMedia,
  updateHomepageMedia,
  type HomepageAdminMedia,
  type HomepageMediaPatch,
} from "./adminApi";
import { uploadToSignedUrl } from "./uploadSigned";
import { useAdminResource } from "./useAdminResource";

const HOMEPAGE_UPLOAD_LIMIT = 25 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

export function AdminHomepagePage() {
  const resource = useAdminResource(listHomepageMedia);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<HomepageAdminMedia | null>(null);
  const feature = resource.data?.feature || null;
  const highlights = [...(resource.data?.highlights || [])]
    .filter((item) => item.status !== "deleted")
    .sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
  const deletedHighlights = (resource.data?.highlights || []).filter(
    (item) => item.status === "deleted",
  );

  async function upload(file: File, assetClass: "feature" | "highlight") {
    const contentType = contentTypeForFile(file);
    if (!contentType || file.size > HOMEPAGE_UPLOAD_LIMIT) {
      setError("Use a JPEG, PNG, WebP, HEIC, or HEIF image no larger than 25 MiB.");
      return;
    }
    setBusy(true);
    setProgress(0);
    setError("");
    setMessage("");
    try {
      const session = await beginAdminUpload({
        assetClass,
        filename: file.name,
        contentType,
        size: file.size,
      });
      await uploadToSignedUrl(session.uploadUrl, file, session.requiredHeaders, setProgress);
      await finalizeAdminUpload({
        mediaId: session.mediaId,
        finalizeToken: session.finalizeToken,
        alt: "",
        active: true,
        ...(assetClass === "highlight"
          ? {
              order:
                highlights.reduce((highest, item) => Math.max(highest, item.order), -1) + 1,
            }
          : {}),
      });
      setMessage(assetClass === "feature" ? "Signature image uploaded." : "Highlight uploaded.");
      await resource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Homepage image could not be uploaded.");
    } finally {
      setBusy(false);
      setProgress(0);
    }
  }

  async function choose(event: ChangeEvent<HTMLInputElement>, assetClass: "feature" | "highlight") {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) await upload(file, assetClass);
  }

  async function patch(item: HomepageAdminMedia, patchValue: HomepageMediaPatch) {
    setBusy(true);
    setError("");
    try {
      await updateHomepageMedia(item.id, item.type, patchValue);
      await resource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Homepage media could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function move(item: HomepageAdminMedia, offset: number) {
    const index = highlights.findIndex((highlight) => highlight.id === item.id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= highlights.length) return;
    const other = highlights[target];
    setBusy(true);
    setError("");
    try {
      await Promise.all([
        updateHomepageMedia(item.id, item.type, { order: other.order }),
        updateHomepageMedia(other.id, other.type, { order: item.order }),
      ]);
      await resource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Highlight order could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleteTarget) return;
    setBusy(true);
    setError("");
    try {
      await deleteHomepageMedia(deleteTarget.id, deleteTarget.type);
      setDeleteTarget(null);
      setMessage("Homepage media moved to recoverable deletion.");
      await resource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Homepage media could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  async function restore(item: HomepageAdminMedia) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await restoreHomepageMedia(item.id, item.type);
      setMessage(response.restored ? "Homepage media restored." : "Homepage media was already active.");
      await resource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Homepage media could not be restored.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="v2-admin-page">
      <header className="v2-admin-page-header">
        <div>
          <p className="section-kicker">Homepage media</p>
          <h1>Signature and Highlights</h1>
          <p>Images are sanitized to web-safe derivatives. Inactive and recoverable media remain unavailable to public visitors.</p>
        </div>
      </header>
      {error || resource.error ? <p className="v2-admin-error" role="alert">{error || resource.error}</p> : null}
      {message ? <p className="v2-admin-success" role="status">{message}</p> : null}
      {busy && progress > 0 ? <progress className="v2-wide-progress" max={100} value={progress}>{progress}%</progress> : null}
      <section className="v2-admin-card">
        <div className="v2-card-header">
          <div><h2>Signature image</h2><p>The opening editorial photograph.</p></div>
          <label className="button">
            <UploadCloud size={16} /> {feature && feature.status !== "deleted" ? "Replace" : "Upload"}
            <input className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" disabled={busy} onChange={(event) => void choose(event, "feature")} />
          </label>
        </div>
        {feature ? <MediaPreview item={feature} busy={busy} onPatch={patch} onDelete={setDeleteTarget} onRestore={restore} /> :
          <p className="v2-admin-empty"><ImagePlus size={24} /> No signature image has been configured.</p>}
      </section>
      <section className="v2-admin-card">
        <div className="v2-card-header">
          <div><h2>Highlights</h2><p>The public presentation mode is selected in Site content.</p></div>
          <label className="button">
            <UploadCloud size={16} /> Add highlight
            <input className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" disabled={busy} onChange={(event) => void choose(event, "highlight")} />
          </label>
        </div>
        <div className="v2-home-media-grid">
          {highlights.map((item, index) => (
            <div className="v2-home-media-item" key={item.id}>
              <MediaPreview item={item} busy={busy} onPatch={patch} onDelete={setDeleteTarget} onRestore={restore} />
              <div className="v2-order-actions">
                <button className="icon-button" type="button" aria-label={`Move ${item.displayName} earlier`} disabled={busy || index === 0} onClick={() => void move(item, -1)}><ArrowUp size={16} /></button>
                <button className="icon-button" type="button" aria-label={`Move ${item.displayName} later`} disabled={busy || index === highlights.length - 1} onClick={() => void move(item, 1)}><ArrowDown size={16} /></button>
              </div>
            </div>
          ))}
          {highlights.length === 0 ? <p className="v2-admin-empty">No active highlights are configured.</p> : null}
        </div>
      </section>
      {deletedHighlights.length > 0 ? (
        <section className="v2-admin-card">
          <div className="v2-card-header">
            <div>
              <h2>Recoverable highlights</h2>
              <p>Restore an item before editing or publishing it.</p>
            </div>
          </div>
          <div className="v2-home-media-grid">
            {deletedHighlights.map((item) => (
              <MediaPreview
                item={item}
                busy={busy}
                key={item.id}
                onPatch={patch}
                onDelete={setDeleteTarget}
                onRestore={restore}
              />
            ))}
          </div>
        </section>
      ) : null}
      <AdminDialog open={Boolean(deleteTarget)} title="Delete homepage media?" busy={busy} confirmLabel="Delete media" onClose={() => setDeleteTarget(null)} onConfirm={remove}>
        <p>The public item is removed immediately; original and derivatives remain recoverable for 30 days.</p>
      </AdminDialog>
    </div>
  );
}

function MediaPreview({
  item,
  busy,
  onPatch,
  onDelete,
  onRestore,
}: {
  item: HomepageAdminMedia;
  busy: boolean;
  onPatch: (item: HomepageAdminMedia, patch: HomepageMediaPatch) => Promise<void>;
  onDelete: (item: HomepageAdminMedia) => void;
  onRestore: (item: HomepageAdminMedia) => Promise<void>;
}) {
  const deleted = item.status === "deleted";
  return (
    <article className="v2-media-preview">
      {item.previewUrl ? <img src={item.previewUrl} alt={item.alt || item.displayName} /> : <div className="v2-media-placeholder">{item.status}</div>}
      <div>
        <strong>{item.displayName}</strong>
        <span>{item.status}</span>
        {item.error ? <small role="alert">{item.error}</small> : null}
        <label>
          <span>Display title</span>
          <input
            defaultValue={item.displayName}
            disabled={busy || deleted}
            maxLength={160}
            onBlur={(event) => {
              if (event.target.value !== item.displayName) void onPatch(item, { title: event.target.value });
            }}
          />
        </label>
        <label>
          <span>Alt text</span>
          <input
            defaultValue={item.alt}
            disabled={busy || deleted}
            maxLength={300}
            onBlur={(event) => {
              if (event.target.value !== item.alt) void onPatch(item, { alt: event.target.value });
            }}
          />
        </label>
        <label className="v2-check-row">
          <input type="checkbox" checked={item.active} disabled={busy || deleted} onChange={(event) => void onPatch(item, { active: event.target.checked })} />
          <span>Publicly active</span>
        </label>
        {deleted ? (
          <button className="button" type="button" disabled={busy} onClick={() => void onRestore(item)}><RotateCcw size={15} /> Restore</button>
        ) : (
          <button className="button danger" type="button" disabled={busy} onClick={() => onDelete(item)}><Trash2 size={15} /> Delete</button>
        )}
      </div>
    </article>
  );
}

function contentTypeForFile(file: File) {
  const browserType = file.type.toLowerCase();
  if (ACCEPTED_TYPES.has(browserType)) return browserType;
  if (/\.jpe?g$/i.test(file.name)) return "image/jpeg";
  if (/\.png$/i.test(file.name)) return "image/png";
  if (/\.webp$/i.test(file.name)) return "image/webp";
  if (/\.heic$/i.test(file.name)) return "image/heic";
  if (/\.heif$/i.test(file.name)) return "image/heif";
  return "";
}
