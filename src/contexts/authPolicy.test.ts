import { describe, expect, it } from "vitest";
import type { GalleryUser } from "../types";
import {
  hasAdminAccess,
  hasOwnerAccess,
  isActiveGalleryProfile,
} from "./authPolicy";

function profile(overrides: Partial<GalleryUser> = {}): GalleryUser {
  return {
    id: "user-1",
    email: "user@example.com",
    displayName: "Gallery user",
    role: "admin",
    allAccess: true,
    allowedAlbumIds: [],
    allowedCategoryIds: [],
    ...overrides,
  };
}

describe("client profile access policy", () => {
  it("denies profiles explicitly marked inactive", () => {
    const inactive = profile({ active: false });
    expect(isActiveGalleryProfile(inactive)).toBe(false);
    expect(hasAdminAccess(inactive)).toBe(false);
    expect(hasOwnerAccess(profile({ role: "owner", active: false }))).toBe(false);
  });

  it("also denies disabled profiles and accepts migrated profiles without active", () => {
    expect(hasAdminAccess(profile({ disabled: true }))).toBe(false);
    expect(hasAdminAccess(profile())).toBe(true);
  });
});
