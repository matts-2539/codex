import { ArrowLeft, Images } from "lucide-react";
import { useEffect, useState } from "react";
import { listenHomepageCycleImages } from "../../services/galleryService";
import { getPublicUrl } from "../../services/storageService";
import type { HomepageCycleImage } from "../../types";

interface HighlightImage extends HomepageCycleImage {
  url: string;
}

export function FeaturedHighlights({
  kicker,
  title,
  intro,
}: {
  kicker: string;
  title: string;
  intro: string;
}) {
  const [images, setImages] = useState<HighlightImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeImage, setActiveImage] = useState<HighlightImage | null>(null);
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
          items.map(async (item) => ({ ...item, url: await getPublicUrl(item.storagePath) })),
        );
        if (!active || currentVersion !== resolutionVersion) return;

        setImages(
          results.flatMap((result) => {
            if (result.status === "fulfilled") return [result.value];
            console.warn("Highlight image skipped", result.reason);
            return [];
          }),
        );
        setLoading(false);
      },
      (nextError) => {
        console.warn("Highlights listener failed", nextError);
        if (!active) return;
        setLoading(false);
        setError("The highlights could not be loaded.");
      },
    );

    return () => {
      active = false;
      stop();
    };
  }, []);

  return (
    <section className="highlights-section" id="highlights">
      <div className="highlights-inner">
        <header className="highlights-heading">
          <div>
            <p className="section-kicker">{kicker}</p>
            <h2>{title}</h2>
          </div>
          <p>{intro}</p>
        </header>

        {loading ? (
          <div className="highlights-state" role="status" aria-label="Loading highlights">
            <span className="loader" />
          </div>
        ) : null}

        {!loading && images.length > 0 ? (
          <div className="featured-masonry">
            {images.map((image, index) => (
              <button
                className="highlight-card"
                key={image.id}
                type="button"
                aria-label={`Open featured photograph ${index + 1}`}
                onClick={() => setActiveImage(image)}
              >
                <img src={image.url} alt="Featured photograph" loading="lazy" decoding="async" />
                <span className="highlight-overlay" aria-hidden="true">Featured work</span>
              </button>
            ))}
          </div>
        ) : null}

        {!loading && images.length === 0 && !error ? (
          <div className="state empty-state highlights-state">
            <Images size={22} />
            <h3>Highlights are being selected</h3>
            <p>Add active highlight images from the dashboard to populate this section.</p>
          </div>
        ) : null}
        {error ? <p className="error-text">{error}</p> : null}
      </div>

      {activeImage ? (
        <div className="highlight-viewer" role="dialog" aria-modal="true" aria-label="Featured photograph">
          <button className="button ghost" type="button" onClick={() => setActiveImage(null)}>
            <ArrowLeft size={17} />
            Back to highlights
          </button>
          <img src={activeImage.url} alt="Featured photograph" />
        </div>
      ) : null}
    </section>
  );
}
