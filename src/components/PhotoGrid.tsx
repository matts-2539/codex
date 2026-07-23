import { ArrowLeft, Download, ImageOff } from "lucide-react";
import { useEffect, useState } from "react";
import { requestAlbumZip, requestPhotoDownloadUrl } from "../services/callables";
import { forceBrowserDownload, getPrivateBlobUrl, getPublicUrl } from "../services/storageService";
import type { Album, PasscodeAccessPhoto, Photo } from "../types";
import { bytesToSize } from "../utils/format";
import { EmptyState } from "./EmptyState";

type PhotoSource =
  | {
      kind: "firebase";
      photo: Photo;
    }
  | {
      kind: "signed";
      photo: PasscodeAccessPhoto;
    };

interface DisplayPhoto {
  id: string;
  filename: string;
  originalFilename: string;
  size: number;
  width: number;
  height: number;
  downloadEnabled: boolean;
  previewUrl: string;
  source: PhotoSource;
}

interface ViewerState {
  photo: DisplayPhoto;
  url: string;
  loading: boolean;
  error: string;
}

export function PhotoGrid({
  album,
  photos,
  passcode,
}: {
  album: Album;
  photos: PhotoSource[];
  passcode?: string;
}) {
  const [displayPhotos, setDisplayPhotos] = useState<DisplayPhoto[]>([]);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<Set<string>>(() => new Set());
  const [selectedDownloadBusy, setSelectedDownloadBusy] = useState(false);
  const [viewer, setViewer] = useState<ViewerState | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];

    async function loadPreviews() {
      try {
        const loaded = await Promise.all(
          photos.map(async (item) => {
            if (item.kind === "signed") {
              return {
                ...item.photo,
                previewUrl: item.photo.previewUrl,
                source: item,
              };
            }

            const previewUrl =
              album.visibility === "public"
                ? await getPublicUrl(item.photo.previewPath)
                : await getPrivateBlobUrl(item.photo.previewPath);

            if (album.visibility !== "public") objectUrls.push(previewUrl);

            return {
              ...item.photo,
              previewUrl,
              source: item,
            };
          }),
        );

        if (!cancelled) setDisplayPhotos(loaded);
      } catch (nextError) {
        console.warn(nextError);
        if (!cancelled) setError("Some photos could not be loaded.");
      }
    }

    loadPreviews();

    return () => {
      cancelled = true;
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [album.visibility, photos]);

  useEffect(() => {
    const visiblePhotoIds = new Set(photos.map((item) => item.photo.id));
    setSelectedPhotoIds((current) => new Set([...current].filter((photoId) => visiblePhotoIds.has(photoId))));
  }, [photos]);

  async function handleDownload(item: DisplayPhoto) {
    if (!album.downloadsEnabled || !item.downloadEnabled) return;

    if (item.source.kind === "signed") {
      if (item.source.photo.downloadUrl) {
        forceBrowserDownload(item.source.photo.downloadUrl);
      }
      return;
    }

    const result = await requestPhotoDownloadUrl(album.id, item.source.photo.id);
    forceBrowserDownload(result.url);
  }

  function togglePhotoSelection(photoId: string) {
    setSelectedPhotoIds((current) => {
      const next = new Set(current);
      if (next.has(photoId)) {
        next.delete(photoId);
      } else {
        next.add(photoId);
      }
      return next;
    });
  }

  async function handleSelectedDownload() {
    if (selectedPhotoIds.size === 0 || !album.downloadsEnabled) return;

    setSelectedDownloadBusy(true);
    setError("");
    try {
      const result = await requestAlbumZip(album.id, passcode, [...selectedPhotoIds]);
      forceBrowserDownload(result.url);
      setSelectedPhotoIds(new Set());
    } catch (nextError) {
      console.warn(nextError);
      setError("The selected images could not be prepared for download.");
    } finally {
      setSelectedDownloadBusy(false);
    }
  }

  async function openViewer(item: DisplayPhoto) {
    setViewer({ photo: item, url: item.previewUrl, loading: true, error: "" });

    try {
      if (item.source.kind === "signed") {
        setViewer({ photo: item, url: item.source.photo.fullUrl || item.source.photo.previewUrl, loading: false, error: "" });
        return;
      }

      const url =
        album.visibility === "public"
          ? await getPublicUrl(item.source.photo.storagePath)
          : await getPrivateBlobUrl(item.source.photo.storagePath);

      setViewer({ photo: item, url, loading: false, error: "" });
    } catch (nextError) {
      console.warn(nextError);
      setViewer({ photo: item, url: item.previewUrl, loading: false, error: "The full-size photo could not be loaded." });
    }
  }

  function closeViewer() {
    if (viewer?.url.startsWith("blob:")) {
      URL.revokeObjectURL(viewer.url);
    }
    setViewer(null);
  }

  if (photos.length === 0) {
    return <EmptyState title="No photos have been added to this album yet." body="Check back soon or add photos from the dashboard." />;
  }

  return (
    <>
      {error ? <p className="error-text">{error}</p> : null}
      {selectedPhotoIds.size > 0 ? (
        <div className="selected-download-action" role="status">
          <button
            className="button primary"
            type="button"
            disabled={selectedDownloadBusy || !album.downloadsEnabled}
            onClick={() => void handleSelectedDownload()}
          >
            <Download size={17} />
            {selectedDownloadBusy ? "Preparing selected images..." : "Download Selected Images"}
            <span className="selected-download-count">{selectedPhotoIds.size}</span>
          </button>
        </div>
      ) : null}
      <div className="photo-grid">
        {displayPhotos.map((item) => (
          <figure className={`photo-tile${selectedPhotoIds.has(item.id) ? " is-selected" : ""}`} key={item.id}>
            <label
              className="photo-select"
              title={
                album.downloadsEnabled && item.downloadEnabled
                  ? `Select ${item.originalFilename}`
                  : "Downloads are disabled for this image"
              }
            >
              <input
                type="checkbox"
                checked={selectedPhotoIds.has(item.id)}
                disabled={!album.downloadsEnabled || !item.downloadEnabled}
                aria-label={`Select ${item.originalFilename} for download`}
                onChange={() => togglePhotoSelection(item.id)}
              />
              <span className="photo-select-mark" aria-hidden="true" />
            </label>
            {item.previewUrl ? (
              <button className="photo-open-button" type="button" onClick={() => void openViewer(item)}>
                <img
                  src={item.previewUrl}
                  alt={item.originalFilename}
                  loading="lazy"
                  decoding="async"
                  onContextMenu={(event) => event.preventDefault()}
                />
              </button>
            ) : (
              <div className="photo-missing">
                <ImageOff size={24} />
              </div>
            )}
            <figcaption>
              <span title={item.originalFilename}>{item.originalFilename}</span>
              <small>
                {item.width}x{item.height} - {bytesToSize(item.size)}
              </small>
              <button
                className="icon-button"
                type="button"
                title="Download full resolution"
                aria-label={`Download ${item.originalFilename}`}
                disabled={!album.downloadsEnabled || !item.downloadEnabled}
                onClick={(event) => {
                  event.stopPropagation();
                  void handleDownload(item);
                }}
              >
                <Download size={18} />
              </button>
            </figcaption>
          </figure>
        ))}
      </div>
      {viewer ? (
        <div className="photo-viewer" role="dialog" aria-modal="true" aria-label={viewer.photo.originalFilename}>
          <div className="photo-viewer-toolbar">
            <button className="button ghost" type="button" onClick={closeViewer}>
              <ArrowLeft size={17} />
              Back to album
            </button>
            <button
              className="button"
              type="button"
              disabled={!album.downloadsEnabled || !viewer.photo.downloadEnabled}
              onClick={() => void handleDownload(viewer.photo)}
            >
              <Download size={17} />
              Download full resolution
            </button>
          </div>
          <div className="photo-viewer-stage">
            {viewer.loading ? <span className="loader" /> : null}
            <img
              src={viewer.url}
              alt={viewer.photo.originalFilename}
              decoding="async"
              onContextMenu={(event) => event.preventDefault()}
            />
            {viewer.error ? <p className="error-text">{viewer.error}</p> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
