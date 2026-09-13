import { CheckCircle2, ImagePlus, RefreshCw, RotateCcw, UploadCloud, XCircle } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { runWithConcurrency } from "../../utils/async";
import {
  beginAdminUpload,
  finalizeAdminUpload,
  listAdminAlbums,
  retryPhotoProcessing,
} from "./adminApi";
import { uploadToSignedUrl } from "./uploadSigned";
import { uploadRowOutcome } from "./uploadState";
import { useAdminResource } from "./useAdminResource";

interface UploadRow {
  id: string;
  albumId: string;
  albumTitle: string;
  filename: string;
  photoId?: string;
  progress: number;
  status: "queued" | "uploading" | "processing" | "completed" | "failed";
  error?: string;
  retryable?: boolean;
  retrying?: boolean;
}

const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

export function AdminUploadsPage() {
  const albumsResource = useAdminResource(() => listAdminAlbums(false));
  const [selectedAlbumId, setSelectedAlbumId] = useState("");
  const [rows, setRows] = useState<UploadRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const albums = albumsResource.data?.albums || [];
  const selectedAlbum = albums.find((album) => album.id === selectedAlbumId) || albums[0] || null;

  function updateRow(id: string, patch: Partial<UploadRow>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  async function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const capturedAlbum = selectedAlbum;
    const files = [...(event.target.files || [])];
    event.target.value = "";
    if (!capturedAlbum || files.length === 0) return;

    const rejected = files.filter((file) => !isSupported(file) || file.size > MAX_UPLOAD_BYTES);
    const accepted = files.filter((file) => isSupported(file) && file.size <= MAX_UPLOAD_BYTES);
    if (rejected.length > 0) {
      setError(`${rejected.length} file(s) were rejected. Use JPEG, PNG, WebP, HEIC, or HEIF up to 100 MiB each.`);
    } else {
      setError("");
    }
    if (accepted.length === 0) return;

    const nextRows: UploadRow[] = accepted.map((file) => ({
      id: crypto.randomUUID(),
      albumId: capturedAlbum.id,
      albumTitle: capturedAlbum.title,
      filename: file.name,
      progress: 0,
      status: "queued",
    }));
    setRows((current) => [...nextRows, ...current]);
    setBusy(true);

    await runWithConcurrency(accepted, 3, async (file, index) => {
      const row = nextRows[index];
      try {
        updateRow(row.id, { status: "uploading", progress: 1 });
        const session = await beginAdminUpload({
          assetClass: "photo",
          albumId: row.albumId,
          variant: "original",
          filename: file.name,
          contentType: contentTypeForFile(file),
          size: file.size,
        });
        updateRow(row.id, { photoId: session.mediaId });
        await uploadToSignedUrl(session.uploadUrl, file, session.requiredHeaders, (progress) => {
          updateRow(row.id, { progress: Math.min(94, Math.max(2, progress)) });
        });
        updateRow(row.id, { status: "processing", progress: 96 });
        const finalized = await finalizeAdminUpload({
          mediaId: session.mediaId,
          finalizeToken: session.finalizeToken,
          alt: "",
          downloadEnabled: true,
        });
        const outcome = uploadRowOutcome(finalized.processingState);
        updateRow(row.id, {
          ...outcome,
          retryable: finalized.processingState === "failed",
        });
      } catch (nextError) {
        updateRow(row.id, {
          status: "failed",
          error: nextError instanceof Error ? nextError.message : "Upload failed.",
        });
      }
    });

    setBusy(false);
  }

  async function retry(row: UploadRow) {
    if (!row.photoId) return;
    updateRow(row.id, {
      status: "processing",
      progress: 98,
      error: undefined,
      retryable: false,
      retrying: true,
    });
    try {
      const response = await retryPhotoProcessing(row.albumId, row.photoId);
      updateRow(row.id, {
        ...uploadRowOutcome(response.processingState),
        retryable: response.processingState === "failed",
        retrying: false,
      });
    } catch (nextError) {
      updateRow(row.id, {
        status: "failed",
        progress: 96,
        retryable: true,
        retrying: false,
        error:
          nextError instanceof Error
            ? nextError.message
            : "Preview generation could not be retried.",
      });
    }
  }

  return (
    <div className="v2-admin-page">
      <header className="v2-admin-page-header">
        <div>
          <p className="section-kicker">Originals and derivatives</p>
          <h1>Uploads</h1>
          <p>Original bytes upload through short-lived resumable sessions; previews are generated server-side.</p>
        </div>
        <button className="button ghost" type="button" onClick={() => void albumsResource.reload()}>
          <RefreshCw size={16} /> Refresh albums
        </button>
      </header>
      {error || albumsResource.error ? <p className="v2-admin-error" role="alert">{error || albumsResource.error}</p> : null}
      <section className="v2-admin-card v2-upload-panel">
        <label>
          <span>Destination album</span>
          <select
            value={selectedAlbum?.id || ""}
            onChange={(event) => setSelectedAlbumId(event.target.value)}
            disabled={albums.length === 0}
          >
            {albums.map((album) => <option key={album.id} value={album.id}>{album.title}</option>)}
          </select>
        </label>
        <label className="v2-upload-drop">
          <UploadCloud size={28} aria-hidden="true" />
          <strong>{selectedAlbum ? `Upload to ${selectedAlbum.title}` : "Create an album before uploading"}</strong>
          <span>JPEG, PNG, WebP, HEIC, or HEIF · 100 MiB maximum · originals stay unchanged</span>
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
            disabled={!selectedAlbum || busy}
            onChange={(event) => void chooseFiles(event)}
          />
        </label>
      </section>
      <section className="v2-admin-card">
        <h2><ImagePlus size={18} /> Upload activity</h2>
        <div className="v2-upload-list">
          {rows.map((row) => (
            <article key={row.id}>
              {row.status === "completed" ? <CheckCircle2 className="success-icon" aria-hidden="true" /> :
                row.status === "failed" ? <XCircle className="error-icon" aria-hidden="true" /> :
                  <span className="loader" aria-hidden="true" />}
              <div>
                <strong>{row.filename}</strong>
                <span>{row.albumTitle} · {row.status}</span>
                {row.error ? <small role="alert">{row.error}</small> : null}
                <progress max={100} value={row.progress}>{row.progress}%</progress>
                {row.status === "failed" && row.retryable && row.photoId ? (
                  <button
                    className="button"
                    type="button"
                    disabled={busy || row.retrying}
                    onClick={() => void retry(row)}
                  >
                    <RotateCcw size={15} aria-hidden="true" />
                    {row.retrying ? "Retrying previews…" : "Retry preview generation"}
                  </button>
                ) : null}
              </div>
            </article>
          ))}
          {rows.length === 0 ? <p>No uploads in this session.</p> : null}
        </div>
      </section>
    </div>
  );
}

function isSupported(file: File) {
  return ACCEPTED_TYPES.has(file.type.toLowerCase()) || Boolean(contentTypeFromName(file.name));
}

function contentTypeFromName(filename: string) {
  if (/\.jpe?g$/i.test(filename)) return "image/jpeg";
  if (/\.png$/i.test(filename)) return "image/png";
  if (/\.webp$/i.test(filename)) return "image/webp";
  if (/\.heic$/i.test(filename)) return "image/heic";
  if (/\.heif$/i.test(filename)) return "image/heif";
  return "";
}

function contentTypeForFile(file: File) {
  const browserType = file.type.toLowerCase();
  return ACCEPTED_TYPES.has(browserType) ? browserType : contentTypeFromName(file.name);
}
