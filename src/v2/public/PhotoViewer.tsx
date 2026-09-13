import {
  ChevronLeft,
  ChevronRight,
  Download,
  Minus,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useBodyScrollLock, useDialogFocusTrap } from "./hooks";
import type { MediaProjection } from "./types";
import {
  bestPreviewVariant,
  formatFileSize,
  isExpiring,
  previewExpiry,
} from "./utils";

interface PhotoViewerProps {
  media: MediaProjection[];
  initialMediaId: string;
  onClose: () => void;
  onRenew?: (mediaId: string) => Promise<MediaProjection | undefined>;
  onDownload?: (media: MediaProjection) => Promise<void>;
}

interface PanPoint {
  x: number;
  y: number;
}

export function PhotoViewer({
  media,
  initialMediaId,
  onClose,
  onRenew,
  onDownload,
}: PhotoViewerProps) {
  const [renewedMedia, setRenewedMedia] = useState<Record<string, MediaProjection>>({});
  const [activeId, setActiveId] = useState(initialMediaId);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<PanPoint>({ x: 0, y: 0 });
  const [imageError, setImageError] = useState("");
  const [renewBusy, setRenewBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const [previewFallback, setPreviewFallback] = useState(false);
  const [imageNonce, setImageNonce] = useState(0);
  const renewedUrlRef = useRef("");
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    panX: number;
    panY: number;
  } | null>(null);
  const dialogRef = useDialogFocusTrap<HTMLDivElement>(true, onClose);
  useBodyScrollLock(true);

  const items = useMemo(
    () => media.map((item) => renewedMedia[item.id] ?? item),
    [media, renewedMedia],
  );

  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.id === activeId),
  );
  const active = items[activeIndex] ?? items[0];
  const preview = active ? bestPreviewVariant(active) : undefined;
  const mayUseOriginal =
    !previewFallback && Boolean(active?.capabilities.viewOriginal) && Boolean(active?.originalUrl);
  const imageUrl = mayUseOriginal ? active?.originalUrl : preview?.url;
  const imageExpiry = mayUseOriginal ? active?.originalExpiresAt : active ? previewExpiry(active) : undefined;
  const transform = `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`;
  const metadata = useMemo(() => {
    if (!active) return "";
    return [
      active.width > 0 && active.height > 0 ? `${active.width} × ${active.height}` : "",
      formatFileSize(active.size),
    ]
      .filter(Boolean)
      .join(" · ");
  }, [active]);

  function resetViewState() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setImageError("");
    setDownloadError("");
    setPreviewFallback(false);
    setImageNonce(0);
    renewedUrlRef.current = "";
  }

  const renewActive = useCallback(async (force = false) => {
    if (!active || renewBusy) return;
    if (!onRenew) {
      if (mayUseOriginal && preview) {
        setPreviewFallback(true);
        setImageError("The full-size view is unavailable. A protected preview is shown instead.");
      } else {
        setImageError("This image could not be loaded.");
      }
      return;
    }
    if (!force && !isExpiring(imageExpiry)) return;
    if (renewedUrlRef.current === imageUrl) {
      if (mayUseOriginal && preview) {
        setPreviewFallback(true);
        setImageError("The full-size view is unavailable. A protected preview is shown instead.");
      } else {
        setImageError("This image could not be loaded.");
      }
      return;
    }
    setRenewBusy(true);
    renewedUrlRef.current = imageUrl ?? "";
    try {
      const renewed = await onRenew(active.id);
      if (!renewed) {
        if (mayUseOriginal && preview) {
          setPreviewFallback(true);
          setImageError("The full-size view is unavailable. A protected preview is shown instead.");
        } else {
          setImageError("This image session expired. Reopen the album to continue.");
        }
        return;
      }
      setRenewedMedia((current) => ({ ...current, [renewed.id]: renewed }));
      setPreviewFallback(false);
      setImageNonce((value) => value + 1);
      setImageError("");
    } catch {
      if (mayUseOriginal && preview) {
        setPreviewFallback(true);
        setImageError("The full-size view is unavailable. A protected preview is shown instead.");
      } else {
        setImageError("This image could not be renewed. Reopen the album to continue.");
      }
    } finally {
      setRenewBusy(false);
    }
  }, [active, imageExpiry, imageUrl, mayUseOriginal, onRenew, preview, renewBusy]);

  useEffect(() => {
    if (!imageExpiry) return;
    const renewAt = Math.max(0, imageExpiry - Date.now() - 30_000);
    const timer = window.setTimeout(() => void renewActive(), Math.min(renewAt, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [active?.id, imageExpiry, renewActive]);

  function showRelative(offset: number) {
    const nextIndex = activeIndex + offset;
    if (nextIndex < 0 || nextIndex >= items.length) return;
    resetViewState();
    setActiveId(items[nextIndex].id);
  }

  function handleDialogKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLInputElement) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      showRelative(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      showRelative(1);
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      setZoom((value) => Math.min(4, value + 0.5));
    } else if (event.key === "-") {
      event.preventDefault();
      setZoom((value) => Math.max(1, value - 0.5));
    } else if (event.key === "0") {
      event.preventDefault();
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
  }

  function beginPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (zoom <= 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  }

  function movePan(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setPan({
      x: drag.panX + event.clientX - drag.startX,
      y: drag.panY + event.clientY - drag.startY,
    });
  }

  function endPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  async function download() {
    if (!active?.capabilities.downloadOriginal || !onDownload || downloadBusy) return;
    setDownloadBusy(true);
    setDownloadError("");
    try {
      await onDownload(active);
    } catch {
      setDownloadError("The original could not be prepared. Please try again.");
    } finally {
      setDownloadBusy(false);
    }
  }

  if (!active || !imageUrl) return null;

  return createPortal(
    <div
      className="pv2-viewer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pv2-viewer-title"
      ref={dialogRef}
      tabIndex={-1}
      onKeyDown={handleDialogKeyDown}
    >
      <header className="pv2-viewer__toolbar">
        <div className="pv2-viewer__identity">
          <span className="pv2-eyebrow">
            {activeIndex + 1} / {items.length}
          </span>
          <h2 id="pv2-viewer-title">{active.displayName}</h2>
          {metadata ? <p>{metadata}</p> : null}
        </div>
        <div className="pv2-viewer__tools" aria-label="Viewer controls">
          <button
            type="button"
            className="pv2-icon-button"
            aria-label="Zoom out"
            disabled={zoom <= 1}
            onClick={() => setZoom((value) => Math.max(1, value - 0.5))}
          >
            <Minus aria-hidden="true" />
          </button>
          <output aria-label="Zoom level">{Math.round(zoom * 100)}%</output>
          <button
            type="button"
            className="pv2-icon-button"
            aria-label="Zoom in"
            disabled={zoom >= 4}
            onClick={() => setZoom((value) => Math.min(4, value + 0.5))}
          >
            <Plus aria-hidden="true" />
          </button>
          <button
            type="button"
            className="pv2-icon-button"
            aria-label="Reset zoom and position"
            disabled={zoom === 1 && pan.x === 0 && pan.y === 0}
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
          >
            <RotateCcw aria-hidden="true" />
          </button>
          {active.capabilities.downloadOriginal && onDownload ? (
            <button
              type="button"
              className="pv2-button pv2-button--small"
              disabled={downloadBusy}
              onClick={() => void download()}
            >
              <Download aria-hidden="true" />
              {downloadBusy ? "Preparing…" : "Download original"}
            </button>
          ) : (
            <span className="pv2-viewer__preview-note">Preview only</span>
          )}
          <button
            type="button"
            className="pv2-icon-button pv2-viewer__close"
            aria-label="Close viewer"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      </header>

      <div
        className={`pv2-viewer__stage ${zoom > 1 ? "is-zoomed" : ""}`}
        onPointerDown={beginPan}
        onPointerMove={movePan}
        onPointerUp={endPan}
        onPointerCancel={endPan}
      >
        <img
          key={`${active.id}:${imageUrl}:${imageNonce}`}
          src={imageUrl}
          alt={active.alt}
          draggable={false}
          decoding="async"
          style={{ transform }}
          onError={() => void renewActive(true)}
        />
        {renewBusy ? (
          <div className="pv2-viewer__notice" role="status">
            <span className="pv2-spinner" aria-hidden="true" />
            Renewing image…
          </div>
        ) : null}
        {imageError ? (
          <div className="pv2-viewer__notice pv2-viewer__notice--error" role="alert">
            <p>{imageError}</p>
            <button className="pv2-button pv2-button--small" type="button" onClick={() => void renewActive(true)}>
              Try again
            </button>
          </div>
        ) : null}
      </div>

      {items.length > 1 ? (
        <>
          <button
            type="button"
            className="pv2-viewer__step pv2-viewer__step--previous"
            aria-label="Previous photograph"
            disabled={activeIndex === 0}
            onClick={() => showRelative(-1)}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <button
            type="button"
            className="pv2-viewer__step pv2-viewer__step--next"
            aria-label="Next photograph"
            disabled={activeIndex === items.length - 1}
            onClick={() => showRelative(1)}
          >
            <ChevronRight aria-hidden="true" />
          </button>
        </>
      ) : null}
      {downloadError ? (
        <p className="pv2-viewer__download-error" role="alert">
          {downloadError}
        </p>
      ) : null}
    </div>,
    document.body,
  );
}
