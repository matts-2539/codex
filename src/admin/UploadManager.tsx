import { CheckCircle2, ImagePlus, Star, Trash2, UploadCloud } from "lucide-react";
import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { ConfirmModal } from "../components/ConfirmModal";
import { EmptyState } from "../components/EmptyState";
import { copyPhotoPreviewToCover } from "../services/callables";
import {
  createPhotoDoc,
  deletePhotoDoc,
  listenAlbumPhotos,
  listenAlbums,
  updatePhotoDownload,
} from "../services/galleryService";
import { deleteStoragePath, uploadFile } from "../services/storageService";
import type { Album, Photo } from "../types";
import { runWithConcurrency } from "../utils/async";
import { sanitizeFilename } from "../utils/format";
import { createImagePreview } from "../utils/images";

const MAX_CONCURRENT_PHOTO_UPLOADS = 3;

interface UploadRow {
  id: string;
  name: string;
  progress: number;
  status: "queued" | "uploading" | "done" | "error";
}

export function UploadManager() {
  const [albums, setAlbums] = useState<Album[]>([]);
  const [selectedAlbumId, setSelectedAlbumId] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [uploadRows, setUploadRows] = useState<UploadRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Photo | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    return listenAlbums((items) => {
      setAlbums(items);
      setSelectedAlbumId((current) => current || items[0]?.id || "");
    });
  }, []);

  const selectedAlbum = useMemo(
    () => albums.find((album) => album.id === selectedAlbumId) || null,
    [albums, selectedAlbumId],
  );

  useEffect(() => {
    if (!selectedAlbumId) {
      setPhotos([]);
      return;
    }
    return listenAlbumPhotos(selectedAlbumId, setPhotos, () => setError("Photos could not be loaded."));
  }, [selectedAlbumId]);

  function updateRow(id: string, patch: Partial<UploadRow>) {
    setUploadRows((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []).filter((file) => file.type.startsWith("image/"));
    if (!selectedAlbum || files.length === 0) return;

    const rows = files.map((file) => ({
      id: crypto.randomUUID(),
      name: file.name,
      progress: 0,
      status: "queued" as const,
    }));
    setUploadRows(rows);
    setBusy(true);
    setError("");

    try {
      const results = await runWithConcurrency(files, MAX_CONCURRENT_PHOTO_UPLOADS, async (file, index) => {
        const rowId = rows[index].id;
        updateRow(rowId, { status: "uploading", progress: 3 });
        const photoId = crypto.randomUUID();
        const safeName = sanitizeFilename(file.name);
        const stamp = Date.now();
        const originalPath = `albums/${selectedAlbum.id}/photos/${photoId}/originals/${stamp}-${safeName}`;
        const previewPath = `albums/${selectedAlbum.id}/photos/${photoId}/previews/${stamp}-${safeName}.jpg`;
        const preview = await createImagePreview(file);

        let originalProgress = 0;
        let previewProgress = 0;
        const updateCombinedProgress = () => {
          updateRow(rowId, {
            progress: Math.min(96, 4 + Math.round(originalProgress * 0.78 + previewProgress * 0.14)),
          });
        };

        const uploadResults = await Promise.allSettled([
          uploadFile(originalPath, file, file.type || "image/jpeg", (progress) => {
            originalProgress = progress;
            updateCombinedProgress();
          }),
          uploadFile(previewPath, preview.blob, "image/jpeg", (progress) => {
            previewProgress = progress;
            updateCombinedProgress();
          }),
        ]);

        if (uploadResults.some((result) => result.status === "rejected")) {
          await Promise.allSettled([deleteStoragePath(originalPath), deleteStoragePath(previewPath)]);
          throw new Error(`Storage upload failed for ${file.name}`);
        }

        try {
          await createPhotoDoc(selectedAlbum.id, photoId, {
            storagePath: originalPath,
            previewPath,
            filename: safeName,
            originalFilename: file.name,
            contentType: file.type || "image/jpeg",
            size: file.size,
            width: preview.sourceWidth,
            height: preview.sourceHeight,
            downloadEnabled: true,
          });
        } catch (nextError) {
          await Promise.allSettled([deleteStoragePath(originalPath), deleteStoragePath(previewPath)]);
          throw nextError;
        }

        if (!selectedAlbum.coverImagePath && index === 0) {
          await copyPhotoPreviewToCover(selectedAlbum.id, photoId).catch((nextError) => {
            console.warn("Initial album cover copy skipped", nextError);
          });
        }

        updateRow(rowId, { status: "done", progress: 100 });
      });

      if (results.some((result) => result.status === "rejected")) {
        results.forEach((result, index) => {
          if (result.status === "rejected") {
            console.warn(result.reason);
            updateRow(rows[index].id, { status: "error" });
          }
        });
        setError("One or more uploads failed. Completed photos were kept.");
      }
    } catch (nextError) {
      console.warn(nextError);
      setError("One or more uploads failed.");
      setUploadRows((rowsNow) =>
        rowsNow.map((row) => (row.status === "uploading" || row.status === "queued" ? { ...row, status: "error" } : row)),
      );
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  }

  async function setCover(photo: Photo) {
    if (!selectedAlbum) return;
    setBusy(true);
    try {
      await copyPhotoPreviewToCover(selectedAlbum.id, photo.id);
    } catch (nextError) {
      console.warn(nextError);
      setError("Cover image could not be updated.");
    } finally {
      setBusy(false);
    }
  }

  async function safeDeletePath(path: string) {
    try {
      await deleteStoragePath(path);
    } catch (nextError) {
      console.warn("Storage delete skipped", nextError);
    }
  }

  async function deletePhoto() {
    if (!selectedAlbum || !deleteTarget) return;
    setBusy(true);
    try {
      await safeDeletePath(deleteTarget.storagePath);
      await safeDeletePath(deleteTarget.previewPath);
      await deletePhotoDoc(selectedAlbum.id, deleteTarget.id);
      setDeleteTarget(null);
    } catch (nextError) {
      console.warn(nextError);
      setError("Photo could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-panel">
      <div className="admin-header-row">
        <div>
          <p className="section-kicker">Uploads</p>
          <h1>Album Uploads</h1>
        </div>
      </div>
      {albums.length === 0 ? (
        <EmptyState title="Create an album first" body="Albums need to exist before photos can be uploaded." />
      ) : (
        <>
          <div className="upload-toolbar">
            <label className="stacked-field">
              <span>Album</span>
              <select value={selectedAlbumId} onChange={(event) => setSelectedAlbumId(event.target.value)}>
                {albums.map((album) => (
                  <option value={album.id} key={album.id}>
                    {album.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="file-button">
              <UploadCloud size={18} />
              <span>Batch upload photos</span>
              <input type="file" accept="image/*" multiple onChange={handleFiles} disabled={busy} />
            </label>
          </div>
          {error ? <p className="error-text">{error}</p> : null}
          {uploadRows.length > 0 ? (
            <div className="upload-list">
              {uploadRows.map((row) => (
                <article key={row.id}>
                  <span>
                    {row.status === "done" ? <CheckCircle2 size={16} /> : <ImagePlus size={16} />}
                    {row.name}
                  </span>
                  <progress value={row.progress} max="100" />
                  <small>{row.status}</small>
                </article>
              ))}
            </div>
          ) : null}
          <div className="admin-list photo-admin-list">
            <h2>Photos</h2>
            {photos.map((photo) => (
              <article key={photo.id} className="list-row">
                <span>
                  <strong>{photo.originalFilename}</strong>
                  <small>{photo.width}x{photo.height}</small>
                </span>
                <div className="row-actions">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={photo.downloadEnabled}
                      onChange={(event) => void updatePhotoDownload(selectedAlbumId, photo.id, event.target.checked)}
                    />
                    Download
                  </label>
                  <button className="icon-button" type="button" title="Set cover" onClick={() => void setCover(photo)}>
                    <Star size={17} />
                  </button>
                  <button className="icon-button danger-text" type="button" title="Delete photo" onClick={() => setDeleteTarget(photo)}>
                    <Trash2 size={17} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete photo?"
        body="This removes the photo metadata, private original, and preview file. This cannot be undone."
        confirmLabel="Delete photo"
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={deletePhoto}
      />
    </div>
  );
}
