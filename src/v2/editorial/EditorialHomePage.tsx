import { ArrowDown, ArrowUpRight, Camera } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlbumDiscovery } from "../public/AlbumDiscovery";
import { Highlights } from "../public/Highlights";
import { MediaImage } from "../public/MediaImage";
import { usePageSeo } from "../public/seo";
import type {
  AlbumSummary,
  HomepageMedia,
  MediaProjection,
  PublicCategory,
  PublicGalleryApi,
  PublicSiteContent,
} from "../public/types";
import { isSafeContactHref, mergeMedia } from "../public/utils";
import { FeaturedProjects } from "./FeaturedProjects";

interface EditorialHomePageProps {
  api: PublicGalleryApi;
  content: PublicSiteContent;
}

interface LoadState<T> {
  data: T;
  loading: boolean;
  error: string;
}

const EMPTY_HOMEPAGE: HomepageMedia = { highlights: [] };

export function EditorialHomePage({ api, content }: EditorialHomePageProps) {
  const [homepage, setHomepage] = useState<LoadState<HomepageMedia>>({
    data: EMPTY_HOMEPAGE,
    loading: true,
    error: "",
  });
  const [albums, setAlbums] = useState<LoadState<AlbumSummary[]>>({
    data: [],
    loading: true,
    error: "",
  });
  const [categories, setCategories] = useState<LoadState<PublicCategory[]>>({
    data: [],
    loading: true,
    error: "",
  });
  const [homepageVersion, setHomepageVersion] = useState(0);
  const [albumVersion, setAlbumVersion] = useState(0);
  const [categoryVersion, setCategoryVersion] = useState(0);

  usePageSeo({
    title: content.seoTitle,
    description: content.seoDescription,
    canonicalPath: "/",
    imageUrl: content.seoImageUrl,
  });

  useEffect(() => {
    const controller = new AbortController();
    api
      .getHomepageMedia(controller.signal)
      .then((data) => setHomepage({ data, loading: false, error: "" }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.warn("Editorial homepage media failed", error);
        setHomepage((current) => ({
          ...current,
          loading: false,
          error: "Selected photographs could not be loaded.",
        }));
      });
    return () => controller.abort();
  }, [api, homepageVersion]);

  useEffect(() => {
    const controller = new AbortController();
    api
      .listAlbums(controller.signal)
      .then((data) => setAlbums({ data, loading: false, error: "" }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.warn("Editorial album catalog failed", error);
        setAlbums((current) => ({
          ...current,
          loading: false,
          error: "Projects and albums are temporarily unavailable.",
        }));
      });
    return () => controller.abort();
  }, [albumVersion, api]);

  useEffect(() => {
    const controller = new AbortController();
    api
      .listCategories(controller.signal)
      .then((data) => setCategories({ data, loading: false, error: "" }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.warn("Editorial category catalog failed", error);
        setCategories((current) => ({
          ...current,
          loading: false,
          error: "Category filters could not be loaded.",
        }));
      });
    return () => controller.abort();
  }, [api, categoryVersion]);

  const renewHomepageMedia = useCallback(
    async (mediaId: string) => {
      if (!api.renewHomepageMedia) return undefined;
      const renewed = await api.renewHomepageMedia(mediaId);
      setHomepage((current) => ({
        ...current,
        data: {
          feature:
            current.data.feature?.id === renewed.id ? renewed : current.data.feature,
          highlights: mergeMedia(current.data.highlights, [renewed]),
        },
      }));
      return renewed;
    },
    [api],
  );

  const safeContactLinks = useMemo(
    () => content.contactLinks.filter((link) => link.label.trim() && isSafeContactHref(link.href)),
    [content.contactLinks],
  );
  const feature: MediaProjection | undefined = homepage.data.feature;

  function retryHomepage() {
    setHomepage((current) => ({ ...current, loading: true, error: "" }));
    setHomepageVersion((value) => value + 1);
  }

  function retryAlbums() {
    setAlbums((current) => ({ ...current, loading: true, error: "" }));
    setAlbumVersion((value) => value + 1);
  }

  function retryCategories() {
    setCategories((current) => ({ ...current, loading: true, error: "" }));
    setCategoryVersion((value) => value + 1);
  }

  return (
    <main className="ev2-main">
      <section className="ev2-hero" aria-labelledby="ev2-hero-title">
        <div className="ev2-hero__media">
          {homepage.loading && !feature ? (
            <div className="ev2-hero__placeholder" role="status">
              <span className="pv2-spinner" aria-hidden="true" />
              <span className="pv2-sr-only">Loading signature photograph</span>
            </div>
          ) : feature ? (
            <MediaImage
              media={{ ...feature, alt: feature.alt || content.heroImageAlt }}
              alt={content.heroImageAlt}
              eager
              sizes="100vw"
              onRenew={renewHomepageMedia}
            />
          ) : (
            <div className="ev2-hero__placeholder">
              <Camera aria-hidden="true" />
              <span>Upload a signature photograph in the administration workspace.</span>
              {homepage.error ? (
                <button type="button" onClick={retryHomepage}>Retry</button>
              ) : null}
            </div>
          )}
        </div>
        <div className="ev2-hero__copy">
          <p>{content.siteName}</p>
          <h1 id="ev2-hero-title">{content.heroTitle}</h1>
          {content.heroIntro ? <span>{content.heroIntro}</span> : null}
          <div className="ev2-hero__actions">
            <Link to="/#projects">
              View projects <ArrowDown aria-hidden="true" />
            </Link>
            <Link to="/#albums">Browse albums</Link>
          </div>
        </div>
      </section>

      <FeaturedProjects
        albums={albums.data}
        loading={albums.loading}
        error={albums.error}
        onRetry={retryAlbums}
      />

      <Highlights
        mode={content.highlightsMode}
        kicker="Selected edit"
        title={content.highlightsTitle}
        intro={content.highlightsIntro}
        items={homepage.data.highlights}
        loading={homepage.loading}
        error={homepage.error}
        onRetry={retryHomepage}
        onRenew={renewHomepageMedia}
      />

      <AlbumDiscovery
        albums={albums.data}
        categories={categories.data}
        content={{
          ...content,
          galleryKicker: "Albums",
          galleryTitle: "Albums and client galleries",
        }}
        loading={albums.loading}
        albumsError={albums.error}
        categoriesError={categories.error}
        onRetryAlbums={retryAlbums}
        onRetryCategories={retryCategories}
      />

      {safeContactLinks.length > 0 ? (
        <section className="ev2-contact" id="contact" aria-labelledby="ev2-contact-title">
          <div>
            <p>Contact</p>
            <h2 id="ev2-contact-title">Start a conversation</h2>
          </div>
          <nav aria-label="Contact destinations">
            {safeContactLinks.map((link) => {
              const external = /^https?:/i.test(link.href);
              return (
                <a
                  href={link.href}
                  key={link.id}
                  target={external ? "_blank" : undefined}
                  rel={external ? "noopener noreferrer" : undefined}
                >
                  {link.label} <ArrowUpRight aria-hidden="true" />
                </a>
              );
            })}
          </nav>
        </section>
      ) : null}
    </main>
  );
}
