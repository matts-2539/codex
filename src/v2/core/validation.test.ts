import { describe, expect, it } from "vitest";
import { canonicalAlbumPath } from "./paths";
import { ContractError, parseAlbumAccess, parseAlbumSummary, parseMediaProjection } from "./validation";

const capabilities = {
  viewMetadata: true,
  viewPreview: true,
  viewOriginal: false,
  downloadOriginal: false,
  manage: false,
};

const variant = {
  url: "https://example.test/preview",
  width: 1200,
  height: 800,
  format: "webp",
  expiresAt: Date.now() + 60_000,
};

const media = {
  id: "photo-1",
  displayName: "Portrait",
  alt: "A portrait",
  width: 6000,
  height: 4000,
  size: 12_000_000,
  previewVariants: [variant],
  capabilities,
};

describe("v2 runtime contracts", () => {
  it("defaults additive editorial fields without changing old album behavior", () => {
    expect(
      parseAlbumSummary({
        id: "album-1",
        title: "Album",
        slug: "album",
        description: "",
        categoryId: "",
        categoryName: "",
        month: 1,
        year: 2026,
        visibility: "public",
        downloadsEnabled: false,
        showCoverPublicly: false,
        photoCount: 0,
      }),
    ).toMatchObject({
      presentationMode: "delivery",
      canvasTone: "noir",
      projectFeatured: false,
      projectLayoutRole: "auto",
    });
  });

  it("accepts preview-only media without original URLs", () => {
    expect(parseMediaProjection(media)).toMatchObject({
      id: "photo-1",
      originalUrl: undefined,
      downloadUrl: undefined,
    });
  });

  it("rejects an original URL when original viewing is disabled", () => {
    expect(() => parseMediaProjection({ ...media, originalUrl: "https://example.test/original" })).toThrow(
      ContractError,
    );
  });

  it("rejects more than 60 media records in an access page", () => {
    const album = {
      id: "album-1",
      title: "Album",
      slug: "album",
      description: "",
      categoryId: "",
      categoryName: "",
      month: 1,
      year: 2026,
      visibility: "public",
      downloadsEnabled: false,
      showCoverPublicly: false,
      photoCount: 61,
    };
    expect(() =>
      parseAlbumAccess({
        album,
        source: "public",
        capabilities,
        media: { items: Array.from({ length: 61 }, (_, index) => ({ ...media, id: `photo-${index}` })), hasMore: false },
      }),
    ).toThrow(/at most 60/);
  });
});

describe("canonicalAlbumPath", () => {
  it("preserves the document id and normalizes the display slug", () => {
    expect(canonicalAlbumPath("abc 123", "  Summer / Light  ")).toBe("/album/abc%20123/summer-light");
  });
});
