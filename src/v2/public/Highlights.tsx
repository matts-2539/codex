import {
  ChevronLeft,
  ChevronRight,
  Images,
  Pause,
  Play,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useReducedMotion } from "./hooks";
import { MediaImage } from "./MediaImage";
import { PhotoViewer } from "./PhotoViewer";
import type { HighlightMode, MediaProjection } from "./types";

interface HighlightsProps {
  mode: HighlightMode;
  kicker: string;
  title: string;
  intro: string;
  items: MediaProjection[];
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  onRenew?: (mediaId: string) => Promise<MediaProjection | undefined>;
  rotationIntervalMs?: number;
}

export function Highlights({
  mode,
  kicker,
  title,
  intro,
  items,
  loading = false,
  error = "",
  onRetry,
  onRenew,
  rotationIntervalMs = 6_500,
}: HighlightsProps) {
  const reducedMotion = useReducedMotion();
  const [renewedMedia, setRenewedMedia] = useState<Record<string, MediaProjection>>({});
  const [activeIndex, setActiveIndex] = useState(0);
  const [manualPaused, setManualPaused] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const [pageHidden, setPageHidden] = useState(
    typeof document !== "undefined" ? document.hidden : false,
  );
  const [viewerId, setViewerId] = useState<string | null>(null);

  const media = useMemo(
    () => items.map((item) => renewedMedia[item.id] ?? item),
    [items, renewedMedia],
  );
  const safeActiveIndex = Math.min(activeIndex, Math.max(0, media.length - 1));

  useEffect(() => {
    const onVisibility = () => setPageHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const rotationPaused =
    manualPaused || interacting || reducedMotion || pageHidden || media.length < 2;

  useEffect(() => {
    if (mode !== "rotation" || rotationPaused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((index) => (Math.min(index, media.length - 1) + 1) % media.length);
    }, Math.max(4_000, rotationIntervalMs));
    return () => window.clearInterval(timer);
  }, [media.length, mode, rotationIntervalMs, rotationPaused]);

  const active = media[safeActiveIndex];
  const statusLabel = useMemo(
    () => (active ? `${active.displayName}, photograph ${safeActiveIndex + 1} of ${media.length}` : ""),
    [active, safeActiveIndex, media.length],
  );

  async function renew(mediaId: string) {
    const renewed = await onRenew?.(mediaId);
    if (renewed) {
      setRenewedMedia((current) => ({ ...current, [renewed.id]: renewed }));
    }
    return renewed;
  }

  function step(offset: number) {
    if (media.length < 2) return;
    setActiveIndex((safeActiveIndex + offset + media.length) % media.length);
  }

  return (
    <section className="pv2-section pv2-highlights" id="highlights" aria-labelledby="pv2-highlights-title">
      <div className="pv2-section__heading">
        <div>
          <p className="pv2-eyebrow">{kicker}</p>
          <h2 id="pv2-highlights-title">{title}</h2>
        </div>
        <p>{intro}</p>
      </div>

      {loading ? (
        <div className="pv2-state pv2-state--tall" role="status">
          <span className="pv2-spinner" aria-hidden="true" />
          <span>Curating highlights…</span>
        </div>
      ) : error ? (
        <div className="pv2-state pv2-state--error" role="alert">
          <Images aria-hidden="true" />
          <h3>Highlights are temporarily unavailable</h3>
          <p>{error}</p>
          {onRetry ? (
            <button className="pv2-button pv2-button--outline" type="button" onClick={onRetry}>
              Try again
            </button>
          ) : null}
        </div>
      ) : media.length === 0 ? (
        <div className="pv2-state pv2-state--tall">
          <Images aria-hidden="true" />
          <h3>A new edit is in progress</h3>
          <p>Selected photographs will appear here soon.</p>
        </div>
      ) : mode === "rotation" && active ? (
        <div
          className="pv2-highlight-rotation"
          onMouseEnter={() => setInteracting(true)}
          onMouseLeave={() => setInteracting(false)}
          onFocusCapture={() => setInteracting(true)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setInteracting(false);
          }}
        >
          <button
            className="pv2-highlight-rotation__image"
            type="button"
            aria-label={`Open ${active.displayName}`}
            onClick={() => setViewerId(active.id)}
          >
            <MediaImage
              media={active}
              eager={safeActiveIndex === 0}
              sizes="(max-width: 820px) 100vw, 82vw"
              onRenew={renew}
            />
            <span className="pv2-highlight-rotation__caption">
              <span>{active.displayName}</span>
              {active.caption ? <small>{active.caption}</small> : null}
            </span>
          </button>
          <div className="pv2-highlight-rotation__controls">
            <button type="button" aria-label="Previous highlight" onClick={() => step(-1)}>
              <ChevronLeft aria-hidden="true" />
            </button>
            <div className="pv2-highlight-rotation__dots" aria-label="Choose highlight">
              {media.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  className={index === safeActiveIndex ? "is-active" : ""}
                  aria-label={`Show highlight ${index + 1}: ${item.displayName}`}
                  aria-current={index === safeActiveIndex ? "true" : undefined}
                  onClick={() => setActiveIndex(index)}
                />
              ))}
            </div>
            <button
              type="button"
              aria-label={manualPaused ? "Resume highlight rotation" : "Pause highlight rotation"}
              aria-pressed={manualPaused}
              disabled={reducedMotion || media.length < 2}
              onClick={() => setManualPaused((paused) => !paused)}
            >
              {manualPaused || reducedMotion ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
            </button>
            <button type="button" aria-label="Next highlight" onClick={() => step(1)}>
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
          <p className="pv2-sr-only" aria-live="polite">
            {statusLabel}
          </p>
        </div>
      ) : (
        <div className="pv2-highlight-masonry">
          {media.map((item, index) => (
            <button
              className="pv2-highlight-card"
              key={item.id}
              type="button"
              aria-label={`Open ${item.displayName}`}
              onClick={() => setViewerId(item.id)}
            >
              <MediaImage
                media={item}
                eager={index < 2}
                sizes="(max-width: 520px) 100vw, (max-width: 900px) 50vw, 33vw"
                onRenew={renew}
              />
              <span>
                <strong>{item.displayName}</strong>
                {item.caption ? <small>{item.caption}</small> : null}
              </span>
            </button>
          ))}
        </div>
      )}

      {viewerId ? (
        <PhotoViewer
          key={viewerId}
          media={media}
          initialMediaId={viewerId}
          onClose={() => setViewerId(null)}
          onRenew={renew}
        />
      ) : null}
    </section>
  );
}
