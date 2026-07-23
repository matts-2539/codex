import { Edit3, Plus, Save, Trash2 } from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { ConfirmModal } from "../components/ConfirmModal";
import { MONTHS, PUBLIC_CATEGORY_PRESETS } from "../constants";
import { createAlbumPasscode, deleteAlbumDeep } from "../services/callables";
import { listenAlbums, listenAllCategories, upsertAlbum } from "../services/galleryService";
import type { Album, Category, AlbumVisibility } from "../types";
import { currentYear, formatMonthYear, slugify } from "../utils/format";
import { PasscodeManager } from "./PasscodeManager";

interface AlbumForm {
  title: string;
  slug: string;
  description: string;
  categoryId: string;
  month: number;
  year: number;
  visibility: AlbumVisibility;
  downloadsEnabled: boolean;
  coverImagePath: string;
  showCoverPublicly: boolean;
}

const emptyForm: AlbumForm = {
  title: "",
  slug: "",
  description: "",
  categoryId: "",
  month: new Date().getMonth() + 1,
  year: currentYear(),
  visibility: "public",
  downloadsEnabled: true,
  coverImagePath: "",
  showCoverPublicly: true,
};

function normalizeCategoryName(value: string) {
  return value.trim().toLowerCase();
}

function presetCategoryValue(label: string) {
  return `preset:${label}`;
}

export function AlbumManager() {
  const [albums, setAlbums] = useState<Album[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Album | null>(null);
  const [form, setForm] = useState<AlbumForm>(emptyForm);
  const [passcodeLabel, setPasscodeLabel] = useState("Album access");
  const [newPasscode, setNewPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    const stopAlbums = listenAlbums(setAlbums, () => setError("Albums could not be loaded."));
    const stopCategories = listenAllCategories(setCategories, () => setError("Categories could not be loaded."));
    return () => {
      stopAlbums();
      stopCategories();
    };
  }, []);

  const selectedAlbum = useMemo(
    () => albums.find((album) => album.id === selectedAlbumId) || null,
    [albums, selectedAlbumId],
  );

  const categoryOptions = useMemo(() => {
    const savedNames = new Set(categories.map((category) => normalizeCategoryName(category.name)));
    const presetOptions = PUBLIC_CATEGORY_PRESETS.filter((label) => !savedNames.has(normalizeCategoryName(label))).map(
      (label) => ({
        id: presetCategoryValue(label),
        name: label,
        isPreset: true,
      }),
    );

    return [
      ...categories.map((category) => ({
        id: category.id,
        name: category.name,
        isPreset: false,
      })),
      ...presetOptions,
    ];
  }, [categories]);

  function getAlbumCategoryFormValue(album: Album) {
    if (album.categoryId) return album.categoryId;
    if (album.categoryName && album.categoryName !== "Uncategorized") return presetCategoryValue(album.categoryName);
    return "";
  }

  function resolveCategorySelection(value: string) {
    if (value.startsWith("preset:")) {
      return {
        id: "",
        name: value.replace("preset:", "") || "Uncategorized",
      };
    }

    const category = categories.find((item) => item.id === value);
    return {
      id: category?.id || "",
      name: category?.name || "Uncategorized",
    };
  }

  function editAlbum(album: Album) {
    setSelectedAlbumId(album.id);
    setPasscodeLabel("Album access");
    setNewPasscode("");
    setSuccess("");
    setForm({
      title: album.title,
      slug: album.slug,
      description: album.description,
      categoryId: getAlbumCategoryFormValue(album),
      month: album.month,
      year: album.year,
      visibility: album.visibility,
      downloadsEnabled: album.downloadsEnabled,
      coverImagePath: album.coverImagePath,
      showCoverPublicly: album.showCoverPublicly,
    });
  }

  function resetForm() {
    setSelectedAlbumId(null);
    setForm(emptyForm);
    setPasscodeLabel("Album access");
    setNewPasscode("");
    setSuccess("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    let savedAlbumId = "";
    try {
      const category = resolveCategorySelection(form.categoryId);
      savedAlbumId = await upsertAlbum(selectedAlbumId, {
        title: form.title,
        slug: form.slug || slugify(form.title),
        description: form.description,
        categoryId: category.id,
        categoryName: category.name,
        month: Number(form.month),
        year: Number(form.year),
        visibility: form.visibility,
        downloadsEnabled: form.downloadsEnabled,
        coverImagePath: form.coverImagePath,
        showCoverPublicly: form.showCoverPublicly,
      });

      if (form.visibility === "locked" && newPasscode.trim()) {
        await createAlbumPasscode(savedAlbumId, passcodeLabel.trim() || "Album access", newPasscode.trim());
      }

      setSelectedAlbumId(savedAlbumId);
      setForm((current) => ({
        ...current,
        slug: current.slug || slugify(current.title),
      }));
      setPasscodeLabel("Album access");
      setNewPasscode("");
      setSuccess(
        form.visibility === "locked" && newPasscode.trim()
          ? "Locked album and passcode saved."
          : "Album saved.",
      );
    } catch (nextError) {
      console.warn(nextError);
      setError(
        savedAlbumId
          ? "The album was saved, but its passcode could not be added. Add it below and try again."
          : "Album could not be saved.",
      );
      if (savedAlbumId) setSelectedAlbumId(savedAlbumId);
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteAlbumDeep(deleteTarget.id);
      setDeleteTarget(null);
      if (selectedAlbumId === deleteTarget.id) resetForm();
    } catch (nextError) {
      console.warn(nextError);
      setError("Album could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-panel two-column-admin">
      <section>
        <div className="admin-header-row">
          <div>
            <p className="section-kicker">Albums</p>
            <h1>{selectedAlbumId ? "Edit Album" : "Create Album"}</h1>
          </div>
          <button className="button ghost" type="button" onClick={resetForm}>
            <Plus size={16} />
            New
          </button>
        </div>
        <form className="admin-form" onSubmit={submit}>
          <label className="stacked-field">
            <span>Title</span>
            <input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} required />
          </label>
          <label className="stacked-field">
            <span>Slug</span>
            <input
              value={form.slug}
              placeholder="auto-created if blank"
              onChange={(event) => setForm({ ...form, slug: event.target.value })}
            />
          </label>
          <label className="stacked-field">
            <span>Description</span>
            <textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </label>
          <div className="form-grid">
            <label className="stacked-field">
              <span>Category</span>
              <select value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })}>
                <option value="">Uncategorized</option>
                {categoryOptions.map((category) => (
                  <option value={category.id} key={category.id}>
                    {category.name}{category.isPreset ? " (quick option)" : ""}
                  </option>
                ))}
              </select>
              <small className="field-help">
                Quick options save the category name immediately. Add them under Categories to manage visibility and permissions.
              </small>
            </label>
            <label className="stacked-field">
              <span>Month</span>
              <select value={form.month} onChange={(event) => setForm({ ...form, month: Number(event.target.value) })}>
                {MONTHS.map((month) => (
                  <option key={month.value} value={month.value}>
                    {month.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="stacked-field">
              <span>Year</span>
              <input
                type="number"
                min="1900"
                max="2100"
                value={form.year}
                onChange={(event) => setForm({ ...form, year: Number(event.target.value) })}
              />
            </label>
            <label className="stacked-field">
              <span>Visibility</span>
              <select
                value={form.visibility}
                onChange={(event) => setForm({ ...form, visibility: event.target.value as AlbumVisibility })}
              >
                <option value="public">Public</option>
                <option value="locked">Locked/private</option>
              </select>
            </label>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={form.downloadsEnabled}
              onChange={(event) => setForm({ ...form, downloadsEnabled: event.target.checked })}
            />
            Enable full-resolution downloads
          </label>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={form.showCoverPublicly}
              onChange={(event) => setForm({ ...form, showCoverPublicly: event.target.checked })}
            />
            Show selected cover publicly
          </label>
          {form.visibility === "locked" ? (
            <fieldset className="passcode-setup">
              <legend>Album password</legend>
              <p>
                Add a password now, or leave this blank for an account-only private album. Additional passwords can be
                managed after saving.
              </p>
              <div className="form-grid">
                <label className="stacked-field">
                  <span>Password label</span>
                  <input
                    value={passcodeLabel}
                    onChange={(event) => setPasscodeLabel(event.target.value)}
                    placeholder="Album access"
                  />
                </label>
                <label className="stacked-field">
                  <span>New password</span>
                  <input
                    type="password"
                    minLength={6}
                    value={newPasscode}
                    onChange={(event) => setNewPasscode(event.target.value)}
                    placeholder={selectedAlbumId ? "Add another password" : "At least 6 characters"}
                  />
                </label>
              </div>
            </fieldset>
          ) : null}
          {error ? <p className="error-text">{error}</p> : null}
          {success ? <p className="success-text">{success}</p> : null}
          <button className="button primary" type="submit" disabled={busy}>
            <Save size={16} />
            {busy ? "Saving..." : "Save album"}
          </button>
        </form>
        <PasscodeManager album={selectedAlbum} />
      </section>
      <section className="admin-list">
        <h2>Album List</h2>
        {albums.map((album) => (
          <article key={album.id} className="list-row">
            <span>
              <strong>{album.title}</strong>
              <small>
                {album.visibility} - {album.categoryName || "Uncategorized"} - {formatMonthYear(album.month, album.year)}
              </small>
            </span>
            <div className="row-actions">
              <button className="icon-button" type="button" onClick={() => editAlbum(album)} title="Edit album">
                <Edit3 size={17} />
              </button>
              <button className="icon-button danger-text" type="button" onClick={() => setDeleteTarget(album)} title="Delete album">
                <Trash2 size={17} />
              </button>
            </div>
          </article>
        ))}
      </section>
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete album?"
        body="This deletes album metadata, photos, passcodes, and associated Storage files. This cannot be undone."
        confirmLabel="Delete album"
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
