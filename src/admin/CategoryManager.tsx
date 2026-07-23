import { Edit3, Eye, EyeOff, Plus, Save, Trash2 } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { ConfirmModal } from "../components/ConfirmModal";
import { PUBLIC_CATEGORY_PRESETS } from "../constants";
import {
  createCategory,
  deleteCategory,
  listenAllCategories,
  updateCategory,
} from "../services/galleryService";
import type { Category } from "../types";

export function CategoryManager() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [selected, setSelected] = useState<Category | null>(null);
  const [name, setName] = useState("");
  const [visible, setVisible] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);
  const [busy, setBusy] = useState(false);
  const [presetBusy, setPresetBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    return listenAllCategories(setCategories, () => setError("Categories could not be loaded."));
  }, []);

  function startEdit(category: Category) {
    setSelected(category);
    setName(category.name);
    setVisible(category.visibleInDropdown);
  }

  function reset() {
    setSelected(null);
    setName("");
    setVisible(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (selected) {
        await updateCategory(selected.id, { name, visibleInDropdown: visible });
      } else {
        await createCategory({ name, visibleInDropdown: visible });
      }
      reset();
    } catch (nextError) {
      console.warn(nextError);
      setError("Category could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function removeCategory() {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      await deleteCategory(deleteTarget.id);
      setDeleteTarget(null);
      if (selected?.id === deleteTarget.id) reset();
    } catch (nextError) {
      console.warn(nextError);
      setError("Category could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  async function createMissingPresetCategories() {
    const savedNames = new Set(categories.map((category) => category.name.trim().toLowerCase()));
    const missing = PUBLIC_CATEGORY_PRESETS.filter((label) => !savedNames.has(label.toLowerCase()));
    if (missing.length === 0) return;

    setPresetBusy(true);
    setError("");
    try {
      await Promise.all(
        missing.map((label) =>
          createCategory({
            name: label,
            visibleInDropdown: true,
          }),
        ),
      );
    } catch (nextError) {
      console.warn(nextError);
      setError("Preset categories could not be created.");
    } finally {
      setPresetBusy(false);
    }
  }

  const missingPresetCount = PUBLIC_CATEGORY_PRESETS.filter(
    (label) => !categories.some((category) => category.name.trim().toLowerCase() === label.toLowerCase()),
  ).length;

  return (
    <div className="admin-panel two-column-admin">
      <section>
        <div className="admin-header-row">
          <div>
            <p className="section-kicker">Categories</p>
            <h1>{selected ? "Edit Category" : "New Category"}</h1>
          </div>
          <button className="button ghost" type="button" onClick={reset}>
            <Plus size={16} />
            New
          </button>
        </div>
        <div className="admin-callout">
          <p>
            Add the public preset categories so the filters visitors see are also real album categories you can manage.
          </p>
          <button
            className="button"
            type="button"
            disabled={presetBusy || missingPresetCount === 0}
            onClick={() => void createMissingPresetCategories()}
          >
            {presetBusy
              ? "Creating..."
              : missingPresetCount === 0
                ? "Preset categories added"
                : `Add ${missingPresetCount} preset categories`}
          </button>
        </div>
        <form className="admin-form" onSubmit={submit}>
          <label className="stacked-field">
            <span>Name</span>
            <input value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label className="checkbox-row">
            <input type="checkbox" checked={visible} onChange={(event) => setVisible(event.target.checked)} />
            Visible in public dropdown
          </label>
          {error ? <p className="error-text">{error}</p> : null}
          <button className="button primary" type="submit" disabled={busy}>
            <Save size={16} />
            Save category
          </button>
        </form>
      </section>
      <section className="admin-list">
        <h2>Category List</h2>
        {categories.map((category) => (
          <article className="list-row" key={category.id}>
            <span>
              <strong>{category.name}</strong>
              <small>{category.visibleInDropdown ? "Shown in dropdown" : "Hidden from dropdown"}</small>
            </span>
            <div className="row-actions">
              {category.visibleInDropdown ? <Eye size={16} /> : <EyeOff size={16} />}
              <button className="icon-button" type="button" onClick={() => startEdit(category)}>
                <Edit3 size={17} />
              </button>
              <button className="icon-button danger-text" type="button" onClick={() => setDeleteTarget(category)}>
                <Trash2 size={17} />
              </button>
            </div>
          </article>
        ))}
      </section>
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete category?"
        body="Albums using this category will keep their stored category name until you edit them."
        confirmLabel="Delete category"
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={removeCategory}
      />
    </div>
  );
}
