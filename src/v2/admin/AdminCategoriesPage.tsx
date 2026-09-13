import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { AdminDialog } from "./AdminDialog";
import {
  deleteAdminCategory,
  listAdminCategories,
  reorderAdminCategories,
  upsertAdminCategory,
  type AdminCategory,
} from "./adminApi";
import { useAdminResource } from "./useAdminResource";
import { useStableIdempotencyKey } from "./useStableIdempotencyKey";

export function AdminCategoriesPage() {
  const resource = useAdminResource(listAdminCategories);
  const [selected, setSelected] = useState<AdminCategory | null>(null);
  const [name, setName] = useState("");
  const [visible, setVisible] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<AdminCategory | null>(null);
  const [replacementId, setReplacementId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const createKey = useStableIdempotencyKey();
  const categories = resource.data?.categories || [];

  function beginEdit(category: AdminCategory) {
    setSelected(category);
    setName(category.name);
    setVisible(category.visibleInDropdown);
    setError("");
    setMessage("");
    createKey.reset();
  }

  function reset() {
    createKey.reset();
    setSelected(null);
    setName("");
    setVisible(true);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await upsertAdminCategory({
        id: selected?.id,
        name,
        visibleInDropdown: visible,
        sortOrder: selected?.sortOrder ?? categories.length,
        ...(!selected ? { idempotencyKey: createKey.getOrCreate() } : {}),
      });
      createKey.reset();
      reset();
      setMessage("Category saved.");
      await resource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Category could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function move(category: AdminCategory, offset: number) {
    const index = categories.findIndex((item) => item.id === category.id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= categories.length) return;
    const next = [...categories];
    [next[index], next[target]] = [next[target], next[index]];
    setBusy(true);
    setError("");
    try {
      await reorderAdminCategories(next.map((item) => item.id));
      await resource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Category order could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleteTarget) return;
    setBusy(true);
    setError("");
    try {
      await deleteAdminCategory(deleteTarget.id, replacementId || undefined);
      if (selected?.id === deleteTarget.id) reset();
      setDeleteTarget(null);
      setReplacementId("");
      setMessage("Category deletion completed or queued with its references reconciled.");
      await resource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Category could not be deleted safely.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="v2-admin-page">
      <header className="v2-admin-page-header">
        <div>
          <p className="section-kicker">Taxonomy</p>
          <h1>Categories</h1>
          <p>Ordering and deletion are server-validated so stale category IDs cannot remain access grants.</p>
        </div>
        <button className="button ghost" type="button" onClick={reset}><Plus size={16} /> New category</button>
      </header>
      {error || resource.error ? <p className="v2-admin-error" role="alert">{error || resource.error}</p> : null}
      {resource.data?.truncated ? (
        <p className="v2-admin-error" role="alert">Only the first 200 categories are available. Consolidate categories before reordering or deleting them.</p>
      ) : null}
      {message ? <p className="v2-admin-success" role="status">{message}</p> : null}
      <div className="v2-admin-split">
        <form className="v2-admin-card v2-admin-form" onSubmit={save}>
          <h2>{selected ? "Edit category" : "New category"}</h2>
          <label>
            <span>Name</span>
            <input value={name} maxLength={120} required onChange={(event) => {
              createKey.reset();
              setName(event.target.value);
            }} />
          </label>
          <label className="v2-check-row">
            <input type="checkbox" checked={visible} onChange={(event) => {
              createKey.reset();
              setVisible(event.target.checked);
            }} />
            <span>Visible in public filters</span>
          </label>
          <button className="button primary" type="submit" disabled={busy}><Save size={16} /> Save category</button>
        </form>
        <section className="v2-admin-card">
          <h2>Public order</h2>
          <div className="v2-admin-list">
            {categories.map((category, index) => (
              <article key={category.id}>
                <button className="v2-admin-list-main" type="button" onClick={() => beginEdit(category)}>
                  <strong>{category.name}</strong>
                  <span>{category.visibleInDropdown ? "Visible" : "Hidden"} · order {index + 1}</span>
                </button>
                <button className="icon-button" type="button" title="Move up" disabled={busy || index === 0} onClick={() => void move(category, -1)}><ArrowUp size={16} /></button>
                <button className="icon-button" type="button" title="Move down" disabled={busy || index === categories.length - 1} onClick={() => void move(category, 1)}><ArrowDown size={16} /></button>
                <button className="icon-button danger-text" type="button" title="Delete category" disabled={busy} onClick={() => setDeleteTarget(category)}><Trash2 size={16} /></button>
              </article>
            ))}
          </div>
        </section>
      </div>
      <AdminDialog
        open={Boolean(deleteTarget)}
        title="Delete category safely?"
        busy={busy}
        confirmLabel="Delete category"
        onClose={() => {
          setDeleteTarget(null);
          setReplacementId("");
        }}
        onConfirm={remove}
      >
        <p>Choose a replacement to migrate album and user references, or leave blank to require the server to prove the category is unused.</p>
        <label className="v2-dialog-field">
          <span>Replacement category</span>
          <select value={replacementId} onChange={(event) => setReplacementId(event.target.value)}>
            <option value="">No replacement — block if referenced</option>
            {categories.filter((item) => item.id !== deleteTarget?.id).map((category) => (
              <option key={category.id} value={category.id}>{category.name}</option>
            ))}
          </select>
        </label>
      </AdminDialog>
    </div>
  );
}
