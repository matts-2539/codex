import { ArrowDown, ArrowUpRight, Camera, MapPin } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import { Link } from "react-router-dom";
import { AlbumDiscovery } from "./AlbumDiscovery";
import { Highlights } from "./Highlights";
import { MediaImage } from "./MediaImage";
import { usePageSeo } from "./seo";
import type {
  AlbumSummary,
  HomepageMedia,
  MediaProjection,
  PublicCategory,
  PublicGalleryApi,
  PublicSiteContent,
} from "./types";
import { isSafeContactHref, mergeMedia } from "./utils";

interface HomePageProps {
  api: PublicGalleryApi;
  content: PublicSiteContent;
}

interface LoadState<T> {
  data: T;
  loading: boolean;
  error: string;
}

const EMPTY_HOMEPAGE: HomepageMedia = { highlights: [] };

export function HomePage({ api, content }: HomePageProps) {
  const heroStyle = {
    "--pv2-hero-title-size-desktop": content.heroTitleSizeDesktop,
    "--pv2-hero-title-size-mobile": content.heroTitleSizeMobile,
  } as CSSProperties;
  const aboutStyle = {
    "--pv2-about-title-size-desktop": content.aboutTitleSizeDesktop,
    "--pv2-about-title-size-mobile": content.aboutTitleSizeMobile,
  } as CSSProperties;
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
        console.warn("Homepage media failed", error);
        setHomepage((current) => ({
          ...current,
          loading: false,
          error: "Selected work could not be loaded.",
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
        console.warn("Album discovery failed", error);
        setAlbums((current) => ({
          ...current,
          loading: false,
          error: "The archive is temporarily unavailable.",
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
        console.warn("Category discovery failed", error);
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
    <main className="pv2-main">
      <section
        className="pv2-hero"
        aria-labelledby="pv2-hero-title"
        style={heroStyle}
      >
        <div className="pv2-hero__atmosphere" aria-hidden="true">
          <span />
          <span />
        </div>
        <div className="pv2-hero__copy">
          <p className="pv2-eyebrow">{content.heroKicker}</p>
          <h1 id="pv2-hero-title">{content.heroTitle}</h1>
          <p className="pv2-hero__intro">{content.heroIntro}</p>
          <div className="pv2-hero__actions">
            <Link className="pv2-button" to="/#albums">
              {content.heroPrimaryLabel}
              <ArrowDown aria-hidden="true" />
            </Link>
            <Link className="pv2-button pv2-button--outline" to="/#highlights">
              {content.heroSecondaryLabel}
            </Link>
          </div>
          <div className="pv2-hero__proof" aria-label="Photography approach">
            <span>
              <Camera aria-hidden="true" />
              Documentary-minded
            </span>
            <span>
              <MapPin aria-hidden="true" />
              California · Worldwide
            </span>
          </div>
        </div>
        <div className="pv2-hero__feature">
          {homepage.loading && !feature ? (
            <div className="pv2-hero__feature-placeholder" role="status">
              <span className="pv2-spinner" aria-hidden="true" />
              <span className="pv2-sr-only">Loading signature photograph</span>
            </div>
          ) : feature ? (
            <MediaImage
              media={{ ...feature, alt: feature.alt || content.heroImageAlt }}
              alt={content.heroImageAlt}
              eager
              sizes="(max-width: 1080px) 100vw, 48vw"
              onRenew={renewHomepageMedia}
            />
          ) : (
            <div className="pv2-hero__feature-placeholder">
              <Camera aria-hidden="true" />
              <span>Signature image</span>
              {homepage.error ? (
                <button type="button" onClick={retryHomepage}>
                  Retry
                </button>
              ) : null}
            </div>
          )}
          <p>
            <span>Signature frame</span>
            <small>Selected from the archive</small>
          </p>
        </div>
      </section>

      <Highlights
        mode={content.highlightsMode}
        kicker={content.highlightsKicker}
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
        content={content}
        loading={albums.loading}
        albumsError={albums.error}
        categoriesError={categories.error}
        onRetryAlbums={retryAlbums}
        onRetryCategories={retryCategories}
      />

      <section
        className="pv2-section pv2-about"
        id="about"
        aria-labelledby="pv2-about-title"
        style={aboutStyle}
      >
        <div>
          <p className="pv2-eyebrow">{content.aboutKicker}</p>
          <h2 id="pv2-about-title">{content.aboutTitle}</h2>
        </div>
        <div className="pv2-about__body">
          <p>{content.aboutBody}</p>
          {safeContactLinks.length > 0 ? (
            <nav className="pv2-contact-links" aria-label="Contact links">
              {safeContactLinks.map((link) => {
                const external = /^https?:/i.test(link.href);
                return (
                  <a
                    href={link.href}
                    key={link.id}
                    target={external ? "_blank" : undefined}
                    rel={external ? "noopener noreferrer" : undefined}
                  >
                    {link.label}
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                );
              })}
            </nav>
          ) : (
            <p className="pv2-about__quiet">Contact destinations will be published here.</p>
          )}
        </div>
      </section>
    </main>
  );
}
