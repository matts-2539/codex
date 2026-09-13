import { describe, expect, it } from "vitest";
import type { AlbumSummary, MediaProjection } from "../public/types";
import { resolveEditorialPhotoRole } from "../public/photoPresentation";
import { selectFeaturedProjects } from "./projectSelection";

function album(id: string, patch: Partial<AlbumSummary> = {}): AlbumSummary {
  return {
    id,
    title: id,
    slug: id,
    description: "",
    categoryId: "events",
    categoryName: "Events",
    month: 7,
    year: 2026,
    visibility: "public",
    downloadsEnabled: false,
    showCoverPublicly: true,
    photoCount: 1,
    coverUrl: `https://example.test/${id}.jpg`,
    projectFeatured: true,
    projectOrder: 0,
    ...patch,
  };
}

const capabilities = {
  viewMetadata: true,
  viewPreview: true,
  viewOriginal: false,
  downloadOriginal: false,
  manage: false,
};

function media(patch: Partial<MediaProjection> = {}): MediaProjection {
  return {
    id: "photo",
    displayName: "Photograph",
    alt: "",
    width: 1600,
    height: 1000,
    size: 0,
    previewVariants: [
      {
        url: "https://example.test/photo.jpg",
        width: 1600,
        height: 1000,
        format: "jpeg",
        expiresAt: Date.now() + 60_000,
      },
    ],
    capabilities,
    ...patch,
  };
}

describe("editorial curation", () => {
  it("shows only explicitly featured public albums with public covers", () => {
    const selected = selectFeaturedProjects([
      album("second", { projectOrder: 2 }),
      album("locked", { visibility: "locked", projectOrder: 0 }),
      album("hidden-cover", { showCoverPublicly: false, projectOrder: 0 }),
      album("not-featured", { projectFeatured: false, projectOrder: 0 }),
      album("first", { projectOrder: 1 }),
    ]);
    expect(selected.map((item) => item.id)).toEqual(["first", "second"]);
  });

  it("honors explicit photo roles and derives restrained automatic roles", () => {
    expect(resolveEditorialPhotoRole(media({ displayRole: "inset" }), 0)).toBe("inset");
    expect(resolveEditorialPhotoRole(media({ width: 900, height: 1500 }), 2)).toBe("pair");
    expect(resolveEditorialPhotoRole(media({ width: 1800, height: 900 }), 3)).toBe("wide");
  });
});
