import { describe, expect, it } from "vitest";
import type {
  AccessCapabilities,
  AlbumAccess,
  MediaProjection,
} from "./types";
import {
  canonicalAlbumPath,
  chooseStrongerAccess,
  formatAlbumDate,
  isSafeContactHref,
  isExpiring,
  mergeMedia,
  slugifyPublicPath,
} from "./utils";

const previewCapabilities: AccessCapabilities = {
  viewMetadata: true,
  viewPreview: true,
  viewOriginal: false,
  downloadOriginal: false,
  manage: false,
};

function projection(id: string, displayName = id): MediaProjection {
  return {
    id,
    displayName,
    alt: displayName,
    width: 1200,
    height: 800,
    size: 1000,
    previewVariants: [
      {
        url: `https://example.test/${id}.webp`,
        width: 1200,
        height: 800,
        format: "webp",
        expiresAt: Date.now() + 60_000,
      },
    ],
    capabilities: previewCapabilities,
  };
}

function access(
  source: AlbumAccess["source"],
  capabilities: AccessCapabilities,
  grantExpiresAt?: number,
): AlbumAccess {
  return {
    source,
    capabilities,
    grantExpiresAt,
    album: {
      id: "album-1",
      title: "Coastal Light",
      slug: "coastal-light",
      description: "",
      categoryId: "travel",
      categoryName: "Travel",
      month: 7,
      year: 2026,
      visibility: "locked",
      downloadsEnabled: capabilities.downloadOriginal,
      showCoverPublicly: true,
      photoCount: 1,
    },
    media: { items: [projection("photo-1")], hasMore: false },
  };
}

describe("public route helpers", () => {
  it("creates stable, encoded canonical album paths", () => {
    expect(
      canonicalAlbumPath({
        id: "album / 42",
        slug: "",
        title: "  Côte d’Azur — Evening  ",
      }),
    ).toBe("/album/album%20%2F%2042/cote-d-azur-evening");
  });

  it("normalizes human titles without accepting punctuation as a slug", () => {
    expect(slugifyPublicPath("  A Walk / After Rain!  ")).toBe("a-walk-after-rain");
    expect(slugifyPublicPath("***")).toBe("");
  });

  it("formats valid album dates and rejects invalid values", () => {
    expect(formatAlbumDate(7, 2026)).toMatch(/July 2026/);
    expect(formatAlbumDate(13, 2026)).toBe("");
  });
});

describe("public access and media helpers", () => {
  it("keeps the response with stronger authoritative capabilities", () => {
    const preview = access("passcode", previewCapabilities, 200);
    const downloadable = access(
      "account",
      { ...previewCapabilities, viewOriginal: true, downloadOriginal: true },
      100,
    );
    expect(chooseStrongerAccess(preview, downloadable)).toBe(downloadable);
    expect(chooseStrongerAccess(downloadable, preview)).toBe(downloadable);
  });

  it("uses the later expiry when capability sets are equal", () => {
    const earlier = access("account", previewCapabilities, 100);
    const later = access("account", previewCapabilities, 200);
    expect(chooseStrongerAccess(earlier, later)).toBe(later);
  });

  it("keeps durable signed-in access regardless of passcode race order", () => {
    const account = access("account", previewCapabilities);
    const laterPasscode = access("passcode", previewCapabilities, 10_000);
    expect(chooseStrongerAccess(account, laterPasscode)).toBe(account);
    expect(chooseStrongerAccess(laterPasscode, account)).toBe(account);
  });

  it("orders equal-capability sources by durable authority before expiry", () => {
    const admin = access("admin", previewCapabilities, 100);
    const account = access("account", previewCapabilities, 200);
    const publicAccess = access("public", previewCapabilities, 300);
    const passcode = access("passcode", previewCapabilities, 400);

    expect(chooseStrongerAccess(passcode, publicAccess)).toBe(publicAccess);
    expect(chooseStrongerAccess(publicAccess, account)).toBe(account);
    expect(chooseStrongerAccess(account, admin)).toBe(admin);
    expect(chooseStrongerAccess(admin, passcode)).toBe(admin);
  });

  it("deduplicates renewed media without changing established order", () => {
    const first = projection("first");
    const second = projection("second");
    const renewed = projection("first", "First, renewed");
    expect(mergeMedia([first, second], [renewed])).toEqual([renewed, second]);
  });

  it("treats URLs within the renewal skew as expiring", () => {
    expect(isExpiring(Date.now() + 10_000)).toBe(true);
    expect(isExpiring(Date.now() + 60_000)).toBe(false);
    expect(isExpiring(undefined)).toBe(false);
  });

  it("allows only encrypted web links or mail addresses", () => {
    expect(isSafeContactHref("https://example.test/contact")).toBe(true);
    expect(isSafeContactHref("mailto:hello@example.test")).toBe(true);
    expect(isSafeContactHref("http://example.test/contact")).toBe(false);
    expect(isSafeContactHref("javascript:alert(1)")).toBe(false);
  });
});
