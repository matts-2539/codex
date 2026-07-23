import { ImagePlus, Trash2, UploadCloud } from "lucide-react";
import { ChangeEvent, useEffect, useState } from "react";
import { ConfirmModal } from "../components/ConfirmModal";
import {
  deleteHomepageFeatureImageDoc,
  deleteHomepageCycleImageDoc,
  listenAllHomepageCycleImages,
  listenHomepageFeatureImage,
  updateHomepageCycleImage,
  upsertHomepageCycleImage,
  upsertHomepageFeatureImage,
} from "../services/galleryService";
import { deleteStoragePath, getPublicUrl, uploadFile } from "../services/storageService";
import type { HomepageCycleImage, HomepageFeatureImage } from "../types";
import { runWithConcurrency } from "../utils/async";
import { sanitizeFilename } from "../utils/format";
import { createImagePreview } from "../utils/images";

const MAX_CONCURRENT_HOMEPAGE_UPLOADS = 3;

interface ImageRow extends HomepageCycleImage {
  url?: string;
}

interface FeatureRow extends HomepageFeatureImage {
  url?: string;
}

export function HomepageImageManager() {
  const [images, setImages] = useState<ImageRow[]>([]);
  const [featureImage, setFeatureImage] = useState<FeatureRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ImageRow | null>(null);
  const [deleteFeatureOpen, setDeleteFeatureOpen] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    return listenHomepageFeatureImage(
      async (image) => {
        if (!image) {
          setFeatureImage(null);
          return;
        }
        try {
          setFeatureImage({ ...image, url: await getPublicUrl(image.storagePath) });
        } catch {
          setFeatureImage(image);
        }
      },
      () => setError("The signature image could not be loaded."),
    );
  }, []);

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

  async function handleFeatureFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file?.type.startsWith("image/")) return;

    setBusy(true);
    setError("");
    const previousPath = featureImage?.storagePath;
    const safeName = sanitizeFilename(file.name);
    const storagePath = `homepageFeature/primary/${Date.now()}-${safeName}.jpg`;

    try {
      const preview = await createImagePreview(file, 2800, 0.9);
      await uploadFile(storagePath, preview.blob, "image/jpeg");
      await upsertHomepageFeatureImage({
        storagePath,
        filename: file.name,
        active: true,
      });
      if (previousPath && previousPath !== storagePath) {
        await deleteStoragePath(previousPath).catch((cleanupError) => {
          console.warn("Previous signature image cleanup failed", cleanupError);
        });
      }
    } catch (nextError) {
      console.warn(nextError);
      await deleteStoragePath(storagePath).catch(() => null);
      setError("The signature image could not be uploaded.");
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  }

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

  async function deleteFeatureImage() {
    if (!featureImage) return;
    setBusy(true);
    setError("");
    try {
      const storagePath = featureImage.storagePath;
      await deleteHomepageFeatureImageDoc();
      await deleteStoragePath(storagePath);
      setFeatureImage(null);
      setDeleteFeatureOpen(false);
    } catch (nextError) {
      console.warn(nextError);
      setError("The signature image could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-panel">
      <div className="admin-header-row">
        <div>
          <p className="section-kicker">Homepage</p>
          <h1>Homepage Images</h1>
        </div>
      </div>
      {error ? <p className="error-text">{error}</p> : null}

      <section className="nested-panel homepage-feature-admin">
        <div className="panel-title-row">
          <div>
            <h2>Signature Image</h2>
            <p className="muted-text">This single photograph appears beside your introduction on the opening screen.</p>
          </div>
          <label className="file-button">
            <UploadCloud size={18} />
            <span>{featureImage ? "Replace image" : "Upload image"}</span>
            <input type="file" accept="image/*" onChange={handleFeatureFile} disabled={busy} />
          </label>
        </div>
        <div className="homepage-feature-preview">
          {featureImage?.url ? (
            <img src={featureImage.url} alt={featureImage.filename} />
          ) : (
            <div className="cover-placeholder">
              <ImagePlus size={24} />
            </div>
          )}
          <div>
            <strong>{featureImage?.filename || "No signature image uploaded"}</strong>
            {featureImage ? (
              <button className="button danger" type="button" onClick={() => setDeleteFeatureOpen(true)}>
                <Trash2 size={16} />
                Delete image
              </button>
            ) : null}
          </div>
        </div>
      </section>

      <div className="admin-header-row homepage-highlights-heading">
        <div>
          <p className="section-kicker">Selected Work</p>
          <h2>Highlights Masonry</h2>
          <p className="muted-text">Active images appear in the highlights section below the opening screen.</p>
        </div>
        <label className="file-button">
          <UploadCloud size={18} />
          <span>Batch upload</span>
          <input type="file" accept="image/*" multiple onChange={handleFiles} disabled={busy} />
        </label>
      </div>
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
          <h3>No highlight images yet</h3>
          <p>Upload public-safe images for the homepage masonry showcase.</p>
        </div>
      ) : null}
      <ConfirmModal
        open={deleteFeatureOpen}
        title="Delete signature image?"
        body="This removes the photograph from the opening screen and deletes its Storage file."
        confirmLabel="Delete image"
        busy={busy}
        onCancel={() => setDeleteFeatureOpen(false)}
        onConfirm={deleteFeatureImage}
      />
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete highlight image?"
        body="This removes the image from the highlights masonry and deletes its Storage file."
        confirmLabel="Delete image"
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={deleteImage}
      />
    </div>
  );
}
