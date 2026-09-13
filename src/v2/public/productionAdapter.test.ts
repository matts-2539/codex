import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AlbumSummary as CoreAlbumSummary,
  DownloadJob,
  SiteContentV2,
} from "../core/contracts";
import { DEFAULT_SITE_CONTENT_V2 } from "../core/defaults";
import {
  createProductionPublicAdapter,
  getProductionPublicAdapter,
  mapSiteContent,
} from "./productionAdapter";

const content: SiteContentV2 = {
  ...DEFAULT_SITE_CONTENT_V2,
  siteName: "Test Gallery",
  heroKicker: "Stories",
  heroTitle: "Held in light",
  heroTitleSizeDesktop: "7.2",
  heroTitleSizeMobile: "4.7",
  heroIntro: "An introduction.",
  heroImageAlt: "A coastal portrait",
  highlightsMode: "rotation",
  highlightsKicker: "Selected",
  highlightsTitle: "Highlights",
  highlightsIntro: "A changing edit.",
  galleryKicker: "Archive",
  galleryTitle: "Albums",
  aboutKicker: "About",
  aboutTitle: "Observant work",
  aboutTitleSizeDesktop: "5.1",
  aboutTitleSizeMobile: "2.8",
  aboutBody: "Made with care.",
  instagramLabel: "Follow on Instagram",
  instagramUrl: "https://instagram.example.test/gallery",
  emailLabel: "Email",
  emailUrl: "mailto:hello@example.test",
  bookingLabel: "Booking",
  bookingUrl: "",
  seoTitle: "Test Gallery SEO",
  seoDescription: "Test gallery description.",
};

function album(id: string): CoreAlbumSummary {
  return {
    id,
    title: `Album ${id}`,
    slug: `album-${id}`,
    description: "",
    categoryId: "stories",
    categoryName: "Stories",
    month: 7,
    year: 2026,
    visibility: "public",
    downloadsEnabled: true,
    showCoverPublicly: false,
    photoCount: 0,
  };
}

describe("production public adapter", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it("returns one stable default adapter instance", () => {
    expect(getProductionPublicAdapter()).toBe(getProductionPublicAdapter());
  });

  it("deduplicates concurrent homepage and catalog consumers", async () => {
    const getHomepage = vi.fn().mockResolvedValue({
      content,
      feature: null,
      highlights: [],
    });
    const getCatalog = vi.fn().mockResolvedValue({
      albums: [album("a")],
      categories: [{ id: "stories", name: "Stories", slug: "stories", sortOrder: 1 }],
    });
    const adapter = createProductionPublicAdapter({
      dependencies: { getHomepage, getCatalog },
    });

    const [siteContent, homepage, albums, categories] = await Promise.all([
      adapter.getSiteContent(),
      adapter.api.getHomepageMedia(),
      adapter.api.listAlbums(),
      adapter.api.listCategories(),
    ]);

    expect(siteContent.siteName).toBe("Test Gallery");
    expect(siteContent.heroTitleSizeDesktop).toBe("7.2");
    expect(siteContent.heroTitleSizeMobile).toBe("4.7");
    expect(siteContent.aboutTitleSizeDesktop).toBe("5.1");
    expect(siteContent.aboutTitleSizeMobile).toBe("2.8");
    expect(homepage.highlights).toEqual([]);
    expect(albums).toHaveLength(1);
    expect(categories).toHaveLength(1);
    expect(getHomepage).toHaveBeenCalledOnce();
    expect(getCatalog).toHaveBeenCalledOnce();
  });

  it("aborts one catalog consumer without cancelling the shared request", async () => {
    let resolveCatalog: ((value: { albums: CoreAlbumSummary[]; categories: [] }) => void) | undefined;
    const getCatalog = vi.fn(
      () =>
        new Promise<{ albums: CoreAlbumSummary[]; categories: [] }>((resolve) => {
          resolveCatalog = resolve;
        }),
    );
    const adapter = createProductionPublicAdapter({ dependencies: { getCatalog } });
    const controller = new AbortController();
    const aborted = adapter.api.listAlbums(controller.signal);
    const surviving = adapter.api.listCategories();
    controller.abort();
    resolveCatalog?.({ albums: [album("a")], categories: [] });

    await expect(aborted).rejects.toMatchObject({ name: "AbortError" });
    await expect(surviving).resolves.toEqual([]);
    expect(getCatalog).toHaveBeenCalledOnce();
  });

  it("uses the exact-ID summary endpoint when an album is outside the cached catalog", async () => {
    const getAlbumSummary = vi.fn().mockResolvedValue(album("deep-link"));
    const adapter = createProductionPublicAdapter({
      dependencies: {
        getCatalog: vi.fn().mockResolvedValue({ albums: [], categories: [] }),
        getAlbumSummary,
      },
    });
    await expect(adapter.api.getAlbumSummary("deep-link")).resolves.toMatchObject({
      id: "deep-link",
    });
    expect(getAlbumSummary).toHaveBeenCalledWith("deep-link");
  });

  it("polls queued ZIP jobs until an expiring download is ready", async () => {
    vi.useFakeTimers();
    const progress = vi.fn();
    const manifest = [
      {
        photoId: "photo-included",
        filename: "portrait.jpg",
        included: true,
      },
      {
        photoId: "photo-disabled",
        included: false,
        reason: "disabled" as const,
      },
    ];
    const queuedJob: DownloadJob = {
      id: "job-1",
      status: "queued",
      progress: 10,
      retryable: true,
      manifest,
    };
    const completedJob: DownloadJob = {
      ...queuedJob,
      status: "completed",
      progress: 100,
      filename: "gallery.zip",
      url: "https://example.test/gallery.zip",
      expiresAt: Date.now() + 60_000,
    };
    const getDownloadJob = vi
      .fn()
      .mockResolvedValueOnce(queuedJob)
      .mockResolvedValueOnce(completedJob);
    const adapter = createProductionPublicAdapter({
      pollIntervalMs: 250,
      dependencies: {
        createAlbumZip: vi.fn().mockResolvedValue({
          mode: "job",
          job: { ...queuedJob, accessToken: "job-access-token" },
        }),
        getDownloadJob,
      },
    });

    const resultPromise = adapter.api.requestAlbumDownload(
      "album-1",
      undefined,
      "grant-token",
      { onProgress: progress },
    );
    await vi.advanceTimersByTimeAsync(250);

    await expect(resultPromise).resolves.toEqual({
      kind: "ready",
      url: "https://example.test/gallery.zip",
      filename: "gallery.zip",
      expiresAt: completedJob.expiresAt,
      manifest,
    });
    expect(getDownloadJob).toHaveBeenNthCalledWith(1, "job-1", "job-access-token");
    expect(progress).toHaveBeenLastCalledWith({
      jobId: "job-1",
      status: "completed",
      progress: 100,
    });
  });

  it("preserves immediate ZIP manifests and omission reasons", async () => {
    const manifest = [
      {
        photoId: "photo-included",
        filename: "portrait.jpg",
        included: true,
      },
      {
        photoId: "photo-missing",
        included: false,
        reason: "missing",
      },
    ];
    const expiresAt = Date.now() + 60_000;
    const adapter = createProductionPublicAdapter({
      dependencies: {
        createAlbumZip: vi.fn().mockResolvedValue({
          mode: "immediate",
          url: "https://example.test/gallery.zip",
          filename: "gallery.zip",
          expiresAt,
          manifest,
        }),
      },
    });

    await expect(
      adapter.api.requestAlbumDownload("album-1", undefined, "grant-token"),
    ).resolves.toEqual({
      kind: "ready",
      url: "https://example.test/gallery.zip",
      filename: "gallery.zip",
      expiresAt,
      manifest,
    });
  });

  it("preserves the initial manifest when a caller keeps a ZIP job queued", async () => {
    const manifest = [
      {
        photoId: "photo-unauthorized",
        included: false,
        reason: "unauthorized",
      },
    ];
    const adapter = createProductionPublicAdapter({
      dependencies: {
        createAlbumZip: vi.fn().mockResolvedValue({
          mode: "job",
          accessToken: "job-access-token",
          job: {
            id: "job-queued",
            status: "queued",
            progress: 0,
            retryable: true,
            manifest,
          },
        }),
      },
    });

    await expect(
      adapter.api.requestAlbumDownload(
        "album-1",
        undefined,
        "grant-token",
        { waitForCompletion: false },
      ),
    ).resolves.toEqual({
      kind: "queued",
      jobId: "job-queued",
      accessToken: "job-access-token",
      message: "Your archive is queued and will be ready shortly.",
      manifest,
    });
  });

  it("rejects unsupported ZIP omission reasons", async () => {
    const adapter = createProductionPublicAdapter({
      dependencies: {
        createAlbumZip: vi.fn().mockResolvedValue({
          mode: "immediate",
          url: "https://example.test/gallery.zip",
          filename: "gallery.zip",
          expiresAt: Date.now() + 60_000,
          manifest: [
            {
              photoId: "photo-1",
              included: false,
              reason: "internal-storage-error",
            },
          ],
        }),
      },
    });

    await expect(
      adapter.api.requestAlbumDownload("album-1", undefined, "grant-token"),
    ).rejects.toThrow("unsupported manifest[0].reason");
  });
});

describe("site content mapping", () => {
  it("maps configured contact destinations and preserves presentation mode", () => {
    const mapped = mapSiteContent(content);
    expect(mapped.highlightsMode).toBe("rotation");
    expect(mapped.contactLinks).toEqual([
      {
        id: "instagram",
        label: "Follow on Instagram",
        href: "https://instagram.example.test/gallery",
      },
      { id: "email", label: "Email", href: "mailto:hello@example.test" },
    ]);
  });
});
