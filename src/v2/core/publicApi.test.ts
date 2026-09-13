import { beforeEach, describe, expect, it, vi } from "vitest";
import { callV2Query } from "../../services/v2Callables";
import {
  getPublicCatalog,
  getPublicCatalogPage,
  MAX_PUBLIC_CATALOG_ALBUMS,
} from "./publicApi";

vi.mock("../../services/v2Callables", () => ({
  callV2Query: vi.fn(),
}));

const callable = vi.mocked(callV2Query);

function album(id: string) {
  return {
    id,
    title: `Album ${id}`,
    slug: `album-${id}`,
    description: "",
    categoryId: "category-1",
    categoryName: "Stories",
    month: 7,
    year: 2026,
    visibility: "public",
    downloadsEnabled: true,
    showCoverPublicly: false,
    photoCount: 0,
  };
}

describe("public catalog pagination", () => {
  beforeEach(() => callable.mockReset());

  it("passes a cursor through the callable page boundary", async () => {
    callable.mockResolvedValue({ albums: [album("a")], categories: [], nextCursor: "next" });
    const page = await getPublicCatalogPage("cursor-1");
    expect(callable).toHaveBeenCalledWith("v2ListPublicAlbums", { cursor: "cursor-1" });
    expect(page.nextCursor).toBe("next");
  });

  it("aggregates pages and deduplicates albums and categories", async () => {
    callable
      .mockResolvedValueOnce({
        albums: [album("a"), album("shared")],
        categories: [
          { id: "later", name: "Later", slug: "later", sortOrder: 20 },
          { id: "shared", name: "Old name", slug: "old", sortOrder: 30 },
        ],
        nextCursor: "cursor-a",
      })
      .mockResolvedValueOnce({
        albums: [{ ...album("shared"), title: "Updated shared album" }, album("b")],
        categories: [
          { id: "first", name: "First", slug: "first", sortOrder: 1 },
          { id: "shared", name: "Shared", slug: "shared", sortOrder: 10 },
        ],
        nextCursor: null,
      });

    const catalog = await getPublicCatalog();
    expect(catalog.albums.map((item) => item.id)).toEqual(["a", "shared", "b"]);
    expect(catalog.albums.find((item) => item.id === "shared")?.title).toBe(
      "Updated shared album",
    );
    expect(catalog.categories.map((item) => item.id)).toEqual(["first", "shared", "later"]);
    expect(callable).toHaveBeenNthCalledWith(1, "v2ListPublicAlbums", {});
    expect(callable).toHaveBeenNthCalledWith(2, "v2ListPublicAlbums", {
      cursor: "cursor-a",
    });
  });

  it("fails closed when a server cursor stalls", async () => {
    callable
      .mockResolvedValueOnce({
        albums: [album("a")],
        categories: [],
        nextCursor: "repeated",
      })
      .mockResolvedValueOnce({
        albums: [album("b")],
        categories: [],
        nextCursor: "repeated",
      });

    await expect(getPublicCatalog()).rejects.toThrow("repeated cursor");
    expect(callable).toHaveBeenCalledTimes(2);
  });

  it("never retains more than the documented catalog bound", async () => {
    callable.mockResolvedValue({
      albums: Array.from({ length: MAX_PUBLIC_CATALOG_ALBUMS + 10 }, (_, index) =>
        album(String(index)),
      ),
      categories: [],
      nextCursor: "unused",
    });
    const catalog = await getPublicCatalog();
    expect(catalog.albums).toHaveLength(MAX_PUBLIC_CATALOG_ALBUMS);
    expect(callable).toHaveBeenCalledOnce();
  });
});
