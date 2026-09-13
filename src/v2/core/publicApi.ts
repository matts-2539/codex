import { callV2Query } from "../../services/v2Callables";
import type { AlbumSummary, MediaProjection, SiteContentV2 } from "./contracts";
import { DEFAULT_SITE_CONTENT_V2 } from "./defaults";
import { parseAlbumSummary, parseMediaProjection } from "./validation";

export interface PublicCategory {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface PublicHomepage {
  content: SiteContentV2;
  feature: MediaProjection | null;
  highlights: MediaProjection[];
}

export interface PublicCatalog {
  albums: AlbumSummary[];
  categories: PublicCategory[];
}

export interface PublicCatalogPage extends PublicCatalog {
  nextCursor?: string;
}

export const MAX_PUBLIC_CATALOG_ALBUMS = 5_000;

export async function getPublicHomepage(): Promise<PublicHomepage> {
  const result = await callV2Query<Record<string, never>, {
    content?: Partial<SiteContentV2>;
    feature?: unknown;
    highlights?: unknown[];
  }>("v2GetPublicHomepage", {});
  return {
    content: normalizeContent(result.content),
    feature: result.feature ? parseMediaProjection(result.feature, "homepage.feature") : null,
    highlights: (result.highlights || []).slice(0, 100).map((item, index) =>
      parseMediaProjection(item, `homepage.highlights[${index}]`),
    ),
  };
}

export async function getPublicCatalogPage(cursor?: string): Promise<PublicCatalogPage> {
  const result = await callV2Query<{ cursor?: string }, {
    albums?: unknown[];
    categories?: unknown[];
    nextCursor?: unknown;
  }>("v2ListPublicAlbums", cursor ? { cursor } : {});
  return {
    albums: (result.albums || []).slice(0, 5000).map((item, index) =>
      parseAlbumSummary(item, `catalog.albums[${index}]`),
    ),
    categories: (result.categories || []).slice(0, 1000).map((item, index) => {
      if (!item || typeof item !== "object") throw new Error(`catalog.categories[${index}] is invalid.`);
      const category = item as Record<string, unknown>;
      if (typeof category.id !== "string" || typeof category.name !== "string") {
        throw new Error(`catalog.categories[${index}] is invalid.`);
      }
      return {
        id: category.id,
        name: category.name,
        slug: typeof category.slug === "string" ? category.slug : "",
        sortOrder: typeof category.sortOrder === "number" ? category.sortOrder : index,
      };
    }),
    nextCursor:
      typeof result.nextCursor === "string" && result.nextCursor
        ? result.nextCursor
        : undefined,
  };
}

export async function getPublicCatalog(): Promise<PublicCatalog> {
  const albums = new Map<string, AlbumSummary>();
  const categories = new Map<string, PublicCategory>();
  const seenCursors = new Set<string>();
  let cursor: string | undefined;

  do {
    const page = await getPublicCatalogPage(cursor);
    page.albums.forEach((album) => {
      if (albums.size < MAX_PUBLIC_CATALOG_ALBUMS || albums.has(album.id)) {
        albums.set(album.id, album);
      }
    });
    page.categories.forEach((category) => categories.set(category.id, category));

    if (!page.nextCursor || albums.size >= MAX_PUBLIC_CATALOG_ALBUMS) break;
    if (page.nextCursor === cursor || seenCursors.has(page.nextCursor)) {
      throw new Error("The public album catalog returned a repeated cursor.");
    }
    seenCursors.add(page.nextCursor);
    cursor = page.nextCursor;
  } while (cursor);

  return {
    albums: [...albums.values()],
    categories: [...categories.values()].sort(
      (left, right) =>
        left.sortOrder - right.sortOrder ||
        left.name.localeCompare(right.name) ||
        left.id.localeCompare(right.id),
    ),
  };
}

function normalizeContent(saved?: Partial<SiteContentV2>): SiteContentV2 {
  const value = { ...DEFAULT_SITE_CONTENT_V2, ...(saved || {}), schemaVersion: 2 as const };
  const safeUrl = (input: unknown, allowMailto = false) => {
    if (typeof input !== "string" || !input.trim()) return "";
    try {
      const url = new URL(input, window.location.origin);
      if (url.protocol !== "https:" && !(allowMailto && url.protocol === "mailto:")) {
        return "";
      }
      return input.trim();
    } catch {
      return "";
    }
  };
  return {
    ...value,
    highlightsMode: value.highlightsMode === "rotation" ? "rotation" : "masonry",
    instagramUrl: safeUrl(value.instagramUrl),
    emailUrl: safeUrl(value.emailUrl, true),
    bookingUrl: safeUrl(value.bookingUrl),
    seoImageUrl: safeUrl(value.seoImageUrl),
  };
}
