import { ImagePlus, Trash2, UploadCloud } from "lucide-react";
import { ChangeEvent, useEffect, useState } from "react";
import { ConfirmModal } from "../components/ConfirmModal";
import {
  deleteHomepageCycleImageDoc,
  listenAllHomepageCycleImages,
  updateHomepageCycleImage,
  upsertHomepageCycleImage,
} from "../services/galleryService";
import { deleteStoragePath, getPublicUrl, uploadFile } from "../services/storageService";
import type { HomepageCycleImage } from "../types";
import { runWithConcurrency } from "../utils/async";
import { sanitizeFilename } from "../utils/format";
import { createImagePreview } from "../utils/images";

const MAX_CONCURRENT_HOMEPAGE_UPLOADS = 3;

interface ImageRow extends HomepageCycleImage {
  url?: string;
}

export function HomepageCycleManager() {
  const [images, setImages] = useState<ImageRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ImageRow | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    return listenAllHomepageCycleImages(
      async (items) => {
        const loaded = await Promise.all(
          items.map(async (item) => {
            try {
              return { ...item, url: await getPublicUrl(item.storagePath) };
            } catch {
              return item;
            }
          }),
        );
        setImages(loaded);
      },
      () => setError("Homepage images could not be loaded."),
    );
  }, []);

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []).filter((file) => file.type.startsWith("image/"));
    if (files.length === 0) return;
    setBusy(true);
    setError("");
    try {
      const results = await runWithConcurrency(files, MAX_CONCURRENT_HOMEPAGE_UPLOADS, async (file, index) => {
        const imageId = crypto.randomUUID();
        const safeName = sanitizeFilename(file.name);
        const preview = await createImagePreview(file, 2400, 0.88);
        const storagePath = `homepageCycle/${imageId}/${Date.now()}-${safeName}.jpg`;

        try {
          await uploadFile(storagePath, preview.blob, "image/jpeg");
          await upsertHomepageCycleImage(imageId, {
            storagePath,
            filename: file.name,
            order: images.length + index,
            active: true,
          });
        } catch (nextError) {
          await deleteStoragePath(storagePath).catch(() => null);
          throw nextError;
        }
      });

      if (results.some((result) => result.status === "rejected")) {
        results.forEach((result) => {
          if (result.status === "rejected") console.warn(result.reason);
        });
        setError("One or more homepage images failed to upload.");
      }
    } catch (nextError) {
      console.warn(nextError);
      setError("Homepage upload failed.");
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  }

  async function deleteImage() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteStoragePath(deleteTarget.storagePath);
      await deleteHomepageCycleImageDoc(deleteTarget.id);
      setDeleteTarget(null);
    } catch (nextError) {
      console.warn(nextError);
      setError("Homepage image could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-panel">
      <div className="admin-header-row">
        <div>
          <p className="section-kicker">Homepage</p>
          <h1>Photo Log Cycle</h1>
        </div>
        <label className="file-button">
          <UploadCloud size={18} />
          <span>Batch upload</span>
          <input type="file" accept="image/*" multiple onChange={handleFiles} disabled={busy} />
        </label>
      </div>
      {error ? <p className="error-text">{error}</p> : null}
      <div className="cycle-admin-grid">
        {images.map((image) => (
          <article className="cycle-admin-card" key={image.id}>
            {image.url ? <img src={image.url} alt={image.filename} loading="lazy" /> : <div className="cover-placeholder" />}
            <div>
              <strong>{image.filename}</strong>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={image.active}
                  onChange={(event) => void updateHomepageCycleImage(image.id, { active: event.target.checked })}
                />
                Active
              </label>
              <label className="stacked-field compact">
                <span>Order</span>
                <input
                  type="number"
                  value={image.order}
                  onChange={(event) => void updateHomepageCycleImage(image.id, { order: Number(event.target.value) })}
                />
              </label>
              <button className="button danger" type="button" onClick={() => setDeleteTarget(image)}>
                <Trash2 size={16} />
                Delete
              </button>
            </div>
          </article>
        ))}
      </div>
      {images.length === 0 ? (
        <div className="state empty-state">
          <ImagePlus size={22} />
          <h3>No homepage images yet</h3>
          <p>Upload public-safe images for the rotating homepage photo log.</p>
        </div>
      ) : null}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete homepage image?"
        body="This removes the image from the homepage cycle and deletes its Storage file."
        confirmLabel="Delete image"
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={deleteImage}
      />
    </div>
  );
}
