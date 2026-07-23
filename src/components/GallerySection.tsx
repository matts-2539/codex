import { CalendarDays, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { listenAlbums, listenVisibleCategories } from "../services/galleryService";
import type { Album, Category } from "../types";
import { AlbumCard } from "./AlbumCard";
import { CategoryFilterChips, type CategoryChip } from "./CategoryFilterChips";
import { EmptyState } from "./EmptyState";
import { LoadingState } from "./LoadingState";

function normalizeCategory(value: string) {
  return value.trim().toLowerCase();
}

function categoryChipKey(label: string) {
  return `name:${normalizeCategory(label)}`;
}

export function GallerySection({
  kicker,
  title,
  searchPlaceholder,
  allCategoriesLabel,
  emptyTitle,
  emptyBody,
}: {
  kicker: string;
  title: string;
  searchPlaceholder: string;
  allCategoriesLabel: string;
  emptyTitle: string;
  emptyBody: string;
}) {
  const [albums, setAlbums] = useState<Album[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [categoryWarning, setCategoryWarning] = useState("");
  const [search, setSearch] = useState("");
  const [monthYear, setMonthYear] = useState("");
  const [categoryKey, setCategoryKey] = useState("");

  useEffect(() => {
    const stopAlbums = listenAlbums(
      (items) => {
        setAlbums(items);
        setLoading(false);
      },
      () => {
        setError("Albums could not be loaded.");
        setLoading(false);
      },
    );
    const stopCategories = listenVisibleCategories(
      (items) => {
        setCategories(items);
        setCategoryWarning("");
      },
      (nextError) => {
        console.warn("Visible categories could not be loaded; using album metadata fallback.", nextError);
        setCategories([]);
        setCategoryWarning("Category filters are using album metadata until Firestore categories are available.");
      },
    );
    return () => {
      stopAlbums();
      stopCategories();
    };
  }, []);

  const categoryChips = useMemo<CategoryChip[]>(() => {
    const chips = new Map<string, CategoryChip>();

    categories.forEach((category) => {
      const key = category.id ? `id:${category.id}` : categoryChipKey(category.name);
      const normalizedNameKey = categoryChipKey(category.name);
      chips.delete(normalizedNameKey);
      chips.set(key, { key, label: category.name });
    });

    albums.forEach((album) => {
      const label = album.categoryName || "Uncategorized";
      const key = categoryChipKey(label);
      if ((!album.categoryId || categoryWarning) && !chips.has(key)) chips.set(key, { key, label });
    });

    return [...chips.values()];
  }, [albums, categories, categoryWarning]);

  const filtered = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return albums.filter((album) => {
      const matchesSearch = !normalizedSearch || album.title.toLowerCase().includes(normalizedSearch);
      const categoryName = normalizeCategory(album.categoryName || "Uncategorized");
      const matchesCategory =
        !categoryKey ||
        (categoryKey.startsWith("id:") && album.categoryId === categoryKey.replace("id:", "")) ||
        (categoryKey.startsWith("name:") && categoryName === categoryKey.replace("name:", ""));
      const matchesDate =
        !monthYear ||
        `${album.year}-${String(album.month).padStart(2, "0")}` === monthYear;
      return matchesSearch && matchesCategory && matchesDate;
    });
  }, [albums, categoryKey, monthYear, search]);

  return (
    <section className="gallery-section" id="gallery">
      <div className="section-heading">
        <div>
          <p className="section-kicker">{kicker}</p>
          <h2>{title}</h2>
        </div>
        <p>Search public galleries, client albums, event collections, and protected folders from one place.</p>
      </div>
      <div className="filter-bar" aria-label="Album filters">
        <label className="field search-field">
          <Search size={17} />
          <input
            type="search"
            placeholder={searchPlaceholder}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="field">
          <CalendarDays size={17} />
          <input type="month" value={monthYear} onChange={(event) => setMonthYear(event.target.value)} />
        </label>
      </div>
      <CategoryFilterChips
        chips={categoryChips}
        selectedKey={categoryKey}
        allLabel={allCategoriesLabel}
        onChange={setCategoryKey}
      />
      {categoryWarning ? <p className="notice filter-notice">{categoryWarning}</p> : null}
      {error ? <p className="error-text">{error}</p> : null}
      {loading ? <LoadingState label="Loading albums" /> : null}
      {!loading && filtered.length === 0 ? (
        <EmptyState title={emptyTitle} body={emptyBody} />
      ) : null}
      <div className="album-grid">
        {filtered.map((album) => (
          <AlbumCard key={album.id} album={album} />
        ))}
      </div>
    </section>
  );
}
