import { ImageOff, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import type { MediaProjection, MediaVariant } from "./types";
import {
  bestPreviewVariant,
  isExpiring,
  mediaSrcSet,
  previewExpiry,
} from "./utils";

interface MediaImageProps {
  media: MediaProjection;
  alt?: string;
  className?: string;
  sizes?: string;
  eager?: boolean;
  decorative?: boolean;
  onRenew?: (mediaId: string) => Promise<MediaProjection | undefined>;
  onRenewed?: (media: MediaProjection) => void;
}

function hasFormat(media: MediaProjection, format: MediaVariant["format"]) {
  return media.previewVariants.some((variant) => variant.format === format);
}

export function MediaImage({
  media,
  alt,
  className,
  sizes = "100vw",
  eager = false,
  decorative = false,
  onRenew,
  onRenewed,
}: MediaImageProps) {
  const [renewedProjection, setRenewedProjection] = useState<MediaProjection | null>(null);
  const projection =
    renewedProjection?.id === media.id &&
    (previewExpiry(renewedProjection) ?? 0) > (previewExpiry(media) ?? 0)
      ? renewedProjection
      : media;
  const [loadState, setLoadState] = useState<{
    source: string;
    status: "loading" | "loaded" | "error" | "renewing";
  }>({ source: "", status: "loading" });
  const [retryNonce, setRetryNonce] = useState(0);
  const [renewedSource, setRenewedSource] = useState("");
  const fallback = useMemo(() => bestPreviewVariant(projection), [projection]);
  const sourceKey = `${fallback?.url ?? "missing"}:${retryNonce}`;
  const status = loadState.source === sourceKey ? loadState.status : "loading";

  function updateStatus(nextStatus: typeof loadState.status) {
    setLoadState({ source: sourceKey, status: nextStatus });
  }

  async function recover(forceReload = false) {
    if (status === "renewing") return;
    if (!onRenew) {
      if (forceReload) {
        setRetryNonce((value) => value + 1);
        updateStatus("loading");
      } else {
        updateStatus("error");
      }
      return;
    }
    if (
      !forceReload &&
      renewedSource === fallback?.url &&
      !isExpiring(previewExpiry(projection), 0)
    ) {
      updateStatus("error");
      return;
    }
    updateStatus("renewing");
    setRenewedSource(fallback?.url ?? "");
    try {
      const renewed = await onRenew(projection.id);
      if (!renewed) {
        updateStatus("error");
        return;
      }
      setRenewedProjection(renewed);
      onRenewed?.(renewed);
      setRetryNonce((value) => value + 1);
      updateStatus("loading");
    } catch {
      updateStatus("error");
    }
  }

  function handleError() {
    void recover();
  }

  if (!fallback) {
    return (
      <div className={`pv2-media pv2-media--missing ${className ?? ""}`} role="img" aria-label={alt ?? media.alt}>
        <ImageOff aria-hidden="true" />
        <span>Image unavailable</span>
      </div>
    );
  }

  const position = projection.focalPoint
    ? `${projection.focalPoint.x * 100}% ${projection.focalPoint.y * 100}%`
    : "50% 50%";

  return (
    <div
      className={`pv2-media ${status === "loaded" ? "is-loaded" : ""} ${className ?? ""}`}
      style={
        projection.blurDataUrl
          ? { backgroundImage: `url("${projection.blurDataUrl.replaceAll('"', "%22")}")` }
          : undefined
      }
    >
      {status !== "error" ? (
        <picture key={sourceKey}>
          {hasFormat(projection, "avif") ? (
            <source type="image/avif" srcSet={mediaSrcSet(projection, "avif")} sizes={sizes} />
          ) : null}
          {hasFormat(projection, "webp") ? (
            <source type="image/webp" srcSet={mediaSrcSet(projection, "webp")} sizes={sizes} />
          ) : null}
          <img
            src={fallback.url}
            srcSet={mediaSrcSet(projection, fallback.format)}
            sizes={sizes}
            alt={decorative ? "" : (alt ?? projection.alt)}
            aria-hidden={decorative || undefined}
            loading={eager ? "eager" : "lazy"}
            fetchPriority={eager ? "high" : "auto"}
            decoding="async"
            style={{ objectPosition: position }}
            onLoad={() => updateStatus("loaded")}
            onError={handleError}
          />
        </picture>
      ) : (
        <div className="pv2-media__error" role="status">
          <ImageOff aria-hidden="true" />
          <span>Image unavailable</span>
          <button type="button" onClick={() => void recover(true)}>
            <RefreshCw aria-hidden="true" />
            Retry
          </button>
        </div>
      )}
      {status === "loading" || status === "renewing" ? (
        <span className="pv2-media__loading" role="status">
          <span className="pv2-spinner" aria-hidden="true" />
          <span className="pv2-sr-only">
            {status === "renewing" ? "Renewing image" : "Loading image"}
          </span>
        </span>
      ) : null}
    </div>
  );
}
