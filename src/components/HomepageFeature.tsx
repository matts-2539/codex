import { Image } from "lucide-react";
import { useEffect, useState } from "react";
import { listenHomepageFeatureImage } from "../services/galleryService";
import { getPublicUrl } from "../services/storageService";

export function HomepageFeature({ alt }: { alt: string }) {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let resolutionVersion = 0;

    const stop = listenHomepageFeatureImage(
      async (image) => {
        const currentVersion = resolutionVersion + 1;
        resolutionVersion = currentVersion;
        setLoading(true);

        if (!image?.active) {
          if (active) {
            setUrl("");
            setLoading(false);
          }
          return;
        }

        try {
          const nextUrl = await getPublicUrl(image.storagePath);
          if (active && currentVersion === resolutionVersion) setUrl(nextUrl);
        } catch (error) {
          console.warn("Signature image could not be loaded", error);
          if (active && currentVersion === resolutionVersion) setUrl("");
        } finally {
          if (active && currentVersion === resolutionVersion) setLoading(false);
        }
      },
      (error) => {
        console.warn("Signature image listener failed", error);
        if (active) setLoading(false);
      },
    );

    return () => {
      active = false;
      stop();
    };
  }, []);

  return (
    <figure className="hero-feature" aria-label="Signature photograph">
      {url ? <img src={url} alt={alt} loading="eager" decoding="async" /> : null}
      {!url ? (
        <div className="hero-feature-placeholder" aria-busy={loading}>
          {loading ? <span className="loader" /> : <Image size={28} />}
          {!loading ? <span>Signature photograph</span> : null}
        </div>
      ) : null}
    </figure>
  );
}
