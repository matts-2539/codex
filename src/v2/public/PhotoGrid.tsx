import { Check, Download, Images, Maximize2 } from "lucide-react";
import { useMemo, useState } from "react";
import { MediaImage } from "./MediaImage";
import { PhotoViewer } from "./PhotoViewer";
import { resolveEditorialPhotoRole } from "./photoPresentation";
import type { MediaProjection } from "./types";
import { formatFileSize } from "./utils";

interface PhotoGridProps {
  items: MediaProjection[];
  loading?: boolean;
  error?: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onRetry?: () => void;
  onRenew?: (mediaId: string) => Promise<MediaProjection | undefined>;
  onDownload?: (media: MediaProjection) => Promise<void>;
  onDownloadSelected?: (mediaIds: string[]) => Promise<void>;
  presentation?: "grid" | "editorial";
}

export function PhotoGrid({
  items,
  loading = false,
  error = "",
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onRetry,
  onRenew,
  onDownload,
  onDownloadSelected,
  presentation = "grid",
}: PhotoGridProps) {
  const [renewedMedia, setRenewedMedia] = useState<Record<string, MediaProjection>>({});
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [downloadBusyIds, setDownloadBusyIds] = useState<Set<string>>(() => new Set());
  const [selectionBusy, setSelectionBusy] = useState(false);
  const [downloadError, setDownloadError] = useState("");

  const media = useMemo(() => {
    const resolved = items.map((item) => renewedMedia[item.id] ?? item);
    return presentation === "editorial"
      ? [...resolved].sort(
          (left, right) =>
            (left.order ?? 0) - (right.order ?? 0) || left.id.localeCompare(right.id),
        )
      : resolved;
  }, [items, presentation, renewedMedia]);
  const visibleIds = useMemo(() => new Set(media.map((item) => item.id)), [media]);
  const visibleSelectedIds = useMemo(
    () => new Set([...selectedIds].filter((id) => visibleIds.has(id))),
    [selectedIds, visibleIds],
  );

  const downloadableIds = useMemo(
    () => new Set(media.filter((item) => item.capabilities.downloadOriginal).map((item) => item.id)),
    [media],
  );

  async function renew(mediaId: string) {
    const renewed = await onRenew?.(mediaId);
    if (renewed) {
      setRenewedMedia((current) => ({ ...current, [renewed.id]: renewed }));
    }
    return renewed;
  }

  function toggleSelection(mediaId: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(mediaId)) next.delete(mediaId);
      else next.add(mediaId);
      return next;
    });
  }

  async function download(item: MediaProjection) {
    if (!item.capabilities.downloadOriginal || !onDownload) return;
    setDownloadError("");
    setDownloadBusyIds((current) => new Set(current).add(item.id));
    try {
      await onDownload(item);
    } catch {
      setDownloadError(`“${item.displayName}” could not be prepared. Please try again.`);
    } finally {
      setDownloadBusyIds((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
    }
  }

  async function downloadSelection() {
    const ids = [...visibleSelectedIds].filter((id) => downloadableIds.has(id));
    if (ids.length === 0 || !onDownloadSelected) return;
    setSelectionBusy(true);
    setDownloadError("");
    try {
      await onDownloadSelected(ids);
      setSelectedIds(new Set());
    } catch {
      setDownloadError("The selected originals could not be prepared. Please try again.");
    } finally {
      setSelectionBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="pv2-photo-grid" aria-label="Loading photographs" aria-busy="true">
        {[1, 1.25, 0.8, 1.4, 0.9, 1.1].map((ratio, index) => (
          <div
            className="pv2-photo-card pv2-photo-card--skeleton"
            style={{ aspectRatio: ratio }}
            key={`${ratio}-${index}`}
          />
        ))}
      </div>
    );
  }

  if (error && media.length === 0) {
    return (
      <div className="pv2-state pv2-state--error" role="alert">
        <Images aria-hidden="true" />
        <h2>Photographs could not be loaded</h2>
        <p>{error}</p>
        {onRetry ? (
          <button className="pv2-button pv2-button--outline" type="button" onClick={onRetry}>
            Try again
          </button>
        ) : null}
      </div>
    );
  }

  if (media.length === 0) {
    return (
      <div className="pv2-state">
        <Images aria-hidden="true" />
        <h2>This album is awaiting its first photographs</h2>
        <p>Check back soon.</p>
      </div>
    );
  }

  return (
    <>
      <div className={`pv2-photo-actions ${presentation === "editorial" ? "ev2-photo-actions" : ""}`}>
        <p aria-live="polite">
          {visibleSelectedIds.size > 0
            ? `${visibleSelectedIds.size} ${visibleSelectedIds.size === 1 ? "photograph" : "photographs"} selected`
            : `${media.length} ${media.length === 1 ? "photograph" : "photographs"} loaded`}
        </p>
        {visibleSelectedIds.size > 0 ? (
          <>
            <button className="pv2-text-button" type="button" onClick={() => setSelectedIds(new Set())}>
              Clear selection
            </button>
            <button
              className="pv2-button pv2-button--small"
              type="button"
              disabled={selectionBusy || !onDownloadSelected}
              onClick={() => void downloadSelection()}
            >
              <Download aria-hidden="true" />
              {selectionBusy ? "Preparing…" : "Download selected"}
            </button>
          </>
        ) : null}
      </div>
      {error ? (
        <div className="pv2-inline-notice" role="status">
          <p>{error} The photographs already loaded remain available.</p>
          {onRetry ? (
            <button type="button" onClick={onRetry}>
              Retry
            </button>
          ) : null}
        </div>
      ) : null}
      {downloadError ? (
        <p className="pv2-inline-error" role="alert">
          {downloadError}
        </p>
      ) : null}

      <div className={`pv2-photo-grid ${presentation === "editorial" ? "ev2-photo-sequence" : ""}`}>
        {media.map((item, index) => {
          const selectable = item.capabilities.downloadOriginal && Boolean(onDownloadSelected);
          const selected = visibleSelectedIds.has(item.id);
          const metadata = [
            item.width && item.height ? `${item.width} × ${item.height}` : "",
            formatFileSize(item.size),
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <figure
              className={`pv2-photo-card ${
                presentation === "editorial"
                  ? `ev2-photo-card ev2-photo-card--${resolveEditorialPhotoRole(item, index)}`
                  : ""
              } ${selected ? "is-selected" : ""}`}
              key={item.id}
            >
              <button
                className="pv2-photo-card__open"
                type="button"
                style={{
                  aspectRatio:
                    item.width > 0 && item.height > 0 ? `${item.width} / ${item.height}` : "4 / 3",
                }}
                aria-label={`Open ${item.displayName}`}
                onClick={() => setViewerId(item.id)}
              >
                <MediaImage
                  media={item}
                  eager={presentation === "editorial" ? index < 2 : index < 4}
                  sizes={
                    presentation === "editorial"
                      ? "(max-width: 720px) 100vw, 92vw"
                      : "(max-width: 620px) 100vw, (max-width: 1000px) 50vw, 33vw"
                  }
                  onRenew={renew}
                />
                <span className="pv2-photo-card__open-icon" aria-hidden="true">
                  <Maximize2 />
                </span>
              </button>
              <figcaption>
                <div>
                  {presentation === "editorial" ? (
                    <>
                      {item.caption ? <strong>{item.caption}</strong> : null}
                      {item.credit ? <small>{item.credit}</small> : null}
                    </>
                  ) : (
                    <>
                      <strong>{item.displayName}</strong>
                      {metadata ? <small>{metadata}</small> : null}
                    </>
                  )}
                </div>
                <div className="pv2-photo-card__actions">
                  {selectable ? (
                    <button
                      className={`pv2-icon-button ${selected ? "is-active" : ""}`}
                      type="button"
                      aria-label={
                        selected
                          ? `Remove ${item.displayName} from download selection`
                          : `Select ${item.displayName} for download`
                      }
                      aria-pressed={selected}
                      onClick={() => toggleSelection(item.id)}
                    >
                      <Check aria-hidden="true" />
                    </button>
                  ) : null}
                  {item.capabilities.downloadOriginal && onDownload ? (
                    <button
                      className="pv2-icon-button"
                      type="button"
                      aria-label={`Download original ${item.displayName}`}
                      disabled={downloadBusyIds.has(item.id)}
                      onClick={() => void download(item)}
                    >
                      <Download aria-hidden="true" />
                    </button>
                  ) : (
                    <span className="pv2-photo-card__preview-label">Preview</span>
                  )}
                </div>
              </figcaption>
            </figure>
          );
        })}
      </div>

      {hasMore ? (
        <div className="pv2-load-more">
          <button
            className="pv2-button pv2-button--outline"
            type="button"
            disabled={loadingMore}
            onClick={onLoadMore}
          >
            {loadingMore ? "Loading…" : "Load more photographs"}
          </button>
        </div>
      ) : null}

      {viewerId ? (
        <PhotoViewer
          key={viewerId}
          media={media}
          initialMediaId={viewerId}
          onClose={() => setViewerId(null)}
          onRenew={renew}
          onDownload={onDownload ? download : undefined}
        />
      ) : null}
    </>
  );
}
