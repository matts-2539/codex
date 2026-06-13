import { useEffect, useState } from "react";
import { listenHomepageCycleImages } from "../services/galleryService";
import { getPublicUrl } from "../services/storageService";
import type { HomepageCycleImage } from "../types";

interface CycleImageWithUrl extends HomepageCycleImage {
  url: string;
}

export function HomepageCycle({ label, caption }: { label: string; caption: string }) {
  const [images, setImages] = useState<CycleImageWithUrl[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let resolutionVersion = 0;

    const stop = listenHomepageCycleImages(
      async (items) => {
        const currentVersion = resolutionVersion + 1;
        resolutionVersion = currentVersion;
        setError("");

        const results = await Promise.allSettled(
          items.map(async (item) => ({
            ...item,
            url: await getPublicUrl(item.storagePath),
          })),
        );
        if (!active || currentVersion !== resolutionVersion) return;

        const resolved = results.flatMap((result) => {
          if (result.status === "fulfilled") return [result.value];
          console.warn("Photo log image skipped", result.reason);
          return [];
        });

        setImages(resolved);
        setIndex(0);
        setLoading(false);

        if (items.length > 0 && resolved.length === 0) {
          setError("The photo log images could not be loaded.");
        }
      },
      (nextError) => {
        console.warn("Photo log listener failed", nextError);
        if (!active) return;
        setLoading(false);
        setError("The photo log could not be loaded.");
      },
    );

    return () => {
      active = false;
      stop();
    };
  }, []);

  useEffect(() => {
    if (images.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % images.length);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [images.length]);

  return (
    <section className="photo-log-section hero-photo-log" id="photo-log" aria-label={label}>
      <div className="section-kicker">{label}</div>
      <div className="cycle-frame">
        {images.map((item, itemIndex) => (
          <img
            key={item.id}
            className={`cycle-image ${itemIndex === index ? "active" : ""}`}
            src={item.url}
            alt={item.filename}
            loading={itemIndex === 0 ? "eager" : "lazy"}
          />
        ))}
        {loading ? (
          <div className="cycle-loading" role="status" aria-label="Loading photo log">
            <span className="loader" />
          </div>
        ) : null}
        {!loading && images.length === 0 && !error ? (
          <div className="cycle-empty">No photo log images are active.</div>
        ) : null}
        <div className="cycle-shade" />
        <div className="cycle-caption">
          <span>{caption}</span>
          <div className="cycle-dots" aria-hidden="true">
            {images.map((item, itemIndex) => (
              <span key={item.id} className={itemIndex === index ? "active" : ""} />
            ))}
          </div>
        </div>
      </div>
      {error ? <p className="error-text">{error}</p> : null}
    </section>
  );
}
