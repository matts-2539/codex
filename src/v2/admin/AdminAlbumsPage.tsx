import { KeyRound, Plus, RefreshCw, RotateCcw, Save, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { AdminDialog } from "./AdminDialog";
import {
  createAlbumPasscodeV2,
  deleteAdminAlbum,
  deleteAlbumPasscodeV2,
  listAdminAlbums,
  listAdminCategories,
  listAlbumPasscodes,
  restoreAdminAlbum,
  setAlbumPasscodeActiveV2,
  upsertAdminAlbum,
  type AdminAlbum,
  type PasscodeRecord,
} from "./adminApi";
import { useAdminResource } from "./useAdminResource";
import { useStableIdempotencyKey } from "./useStableIdempotencyKey";

interface AlbumForm {
  id?: string;
  title: string;
  slug: string;
  description: string;
  categoryId: string;
  month: number;
  year: number;
  visibility: "public" | "locked";
  downloadsEnabled: boolean;
  showCoverPublicly: boolean;
  presentationMode: "delivery" | "editorial";
  canvasTone: "noir" | "charcoal" | "paper";
  projectFeatured: boolean;
  projectOrder: number;
  projectLayoutRole: "auto" | "lead" | "portrait" | "pair" | "wide";
  projectStatement: string;
  location: string;
}

const emptyForm = (): AlbumForm => ({
  title: "",
  slug: "",
  description: "",
  categoryId: "",
  month: new Date().getMonth() + 1,
  year: new Date().getFullYear(),
  visibility: "public",
  downloadsEnabled: true,
  showCoverPublicly: true,
  presentationMode: "delivery",
  canvasTone: "noir",
  projectFeatured: false,
  projectOrder: 0,
  projectLayoutRole: "auto",
  projectStatement: "",
  location: "",
});

export function AdminAlbumsPage() {
  const albumsResource = useAdminResource(() => listAdminAlbums(true));
  const categoriesResource = useAdminResource(listAdminCategories);
  const [form, setForm] = useState<AlbumForm>(emptyForm);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AdminAlbum | null>(null);
  const createKey = useStableIdempotencyKey();
  const albums = albumsResource.data?.albums || [];
  const categories = categoriesResource.data?.categories || [];

  const selected = albums.find((album) => album.id === form.id) || null;

  function edit(album: AdminAlbum) {
    setMessage("");
    setError("");
    createKey.reset();
    setForm({
      id: album.id,
      title: album.title,
      slug: album.slug,
      description: album.description,
      categoryId: album.categoryId,
      month: album.month,
      year: album.year,
      visibility: album.visibility,
      downloadsEnabled: album.downloadsEnabled,
      showCoverPublicly: album.showCoverPublicly,
      presentationMode: album.presentationMode || "delivery",
      canvasTone: album.canvasTone || "noir",
      projectFeatured: album.projectFeatured || false,
      projectOrder: album.projectOrder || 0,
      projectLayoutRole: album.projectLayoutRole || "auto",
      projectStatement: album.projectStatement || "",
      location: album.location || "",
    });
  }

  function updateForm(patch: Partial<AlbumForm>) {
    createKey.reset();
    setForm((current) => ({ ...current, ...patch }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const category = categories.find((item) => item.id === form.categoryId);
      const response = await upsertAdminAlbum({
        ...form,
        ...(!form.id ? { idempotencyKey: createKey.getOrCreate() } : {}),
        categoryName: category?.name || "",
        photoCount: selected?.photoCount || 0,
        schemaVersion: 2,
      });
      createKey.reset();
      edit(response.album);
      setMessage("Album saved.");
      await albumsResource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Album could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleteTarget) return;
    setBusy(true);
    setError("");
    try {
      await deleteAdminAlbum(deleteTarget.id);
      setDeleteTarget(null);
      if (form.id === deleteTarget.id) {
        createKey.reset();
        setForm(emptyForm());
      }
      setMessage("Album deletion queued. It remains recoverable for 30 days.");
      await albumsResource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Album could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  async function restore(album: AdminAlbum) {
    setBusy(true);
    setError("");
    try {
      await restoreAdminAlbum(album.id);
      setMessage("Album restored.");
      await albumsResource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Album could not be restored.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="v2-admin-page">
      <header className="v2-admin-page-header">
        <div>
          <p className="section-kicker">Collections</p>
          <h1>Albums</h1>
          <p>Create public or discoverable locked galleries without exposing private media paths.</p>
        </div>
        <div className="v2-admin-header-actions">
          <button className="button ghost" type="button" onClick={() => {
            createKey.reset();
            setForm(emptyForm());
          }}>
            <Plus size={16} /> New album
          </button>
          <button className="button ghost" type="button" onClick={() => void albumsResource.reload()}>
            <RefreshCw size={16} /> Refresh
          </button>
        </div>
      </header>
      {albumsResource.error || categoriesResource.error || error ? (
        <p className="v2-admin-error" role="alert">{error || albumsResource.error || categoriesResource.error}</p>
      ) : null}
      {message ? <p className="v2-admin-success" role="status">{message}</p> : null}
      <div className="v2-admin-split">
        <form className="v2-admin-card v2-admin-form" onSubmit={save}>
          <h2>{form.id ? "Edit album" : "New album"}</h2>
          <label>
            <span>Title</span>
            <input value={form.title} maxLength={200} required onChange={(event) => updateForm({ title: event.target.value })} />
          </label>
          <label>
            <span>Slug</span>
            <input value={form.slug} maxLength={200} placeholder="Generated when blank" onChange={(event) => updateForm({ slug: event.target.value })} />
          </label>
          <label>
            <span>Description</span>
            <textarea value={form.description} maxLength={4000} rows={4} onChange={(event) => updateForm({ description: event.target.value })} />
          </label>
          <div className="v2-field-grid">
            <label>
              <span>Category</span>
              <select value={form.categoryId} onChange={(event) => updateForm({ categoryId: event.target.value })}>
                <option value="">Uncategorized</option>
                {categories.filter((item) => !item.deletedAt).map((category) => (
                  <option key={category.id} value={category.id}>{category.name}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Visibility</span>
              <select value={form.visibility} onChange={(event) => updateForm({ visibility: event.target.value as AlbumForm["visibility"] })}>
                <option value="public">Public</option>
                <option value="locked">Locked</option>
              </select>
            </label>
            <label>
              <span>Month</span>
              <input type="number" min={1} max={12} value={form.month} onChange={(event) => updateForm({ month: Number(event.target.value) })} />
            </label>
            <label>
              <span>Year</span>
              <input type="number" min={1900} max={2200} value={form.year} onChange={(event) => updateForm({ year: Number(event.target.value) })} />
            </label>
          </div>
          <label className="v2-check-row">
            <input type="checkbox" checked={form.downloadsEnabled} onChange={(event) => updateForm({ downloadsEnabled: event.target.checked })} />
            <span>Allow original downloads</span>
          </label>
          <label className="v2-check-row">
            <input type="checkbox" checked={form.showCoverPublicly} onChange={(event) => updateForm({ showCoverPublicly: event.target.checked })} />
            <span>Show public-safe cover</span>
          </label>
          <fieldset className="v2-curation-fields">
            <legend>Project presentation</legend>
            <p>
              These controls affect only the editorial public design. Delivery
              remains the safe default for existing and private albums.
            </p>
            <label className="v2-check-row">
              <input
                type="checkbox"
                checked={form.projectFeatured}
                onChange={(event) => updateForm({ projectFeatured: event.target.checked })}
              />
              <span>Feature this public album as a project</span>
            </label>
            <div className="v2-field-grid">
              <label>
                <span>Project order</span>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={form.projectOrder}
                  onChange={(event) => updateForm({ projectOrder: Number(event.target.value) })}
                />
              </label>
              <label>
                <span>Homepage role</span>
                <select
                  value={form.projectLayoutRole}
                  onChange={(event) =>
                    updateForm({
                      projectLayoutRole: event.target.value as AlbumForm["projectLayoutRole"],
                    })
                  }
                >
                  <option value="auto">Automatic from image ratio</option>
                  <option value="lead">Lead / full width</option>
                  <option value="portrait">Portrait feature</option>
                  <option value="pair">Paired project</option>
                  <option value="wide">Wide project</option>
                </select>
              </label>
              <label>
                <span>Album experience</span>
                <select
                  value={form.presentationMode}
                  onChange={(event) =>
                    updateForm({
                      presentationMode: event.target.value as AlbumForm["presentationMode"],
                    })
                  }
                >
                  <option value="delivery">Delivery grid</option>
                  <option value="editorial">Editorial story</option>
                </select>
              </label>
              <label>
                <span>Canvas</span>
                <select
                  value={form.canvasTone}
                  onChange={(event) =>
                    updateForm({ canvasTone: event.target.value as AlbumForm["canvasTone"] })
                  }
                >
                  <option value="noir">Noir</option>
                  <option value="charcoal">Charcoal</option>
                  <option value="paper">Warm paper</option>
                </select>
              </label>
            </div>
            <label>
              <span>Project location</span>
              <input
                value={form.location}
                maxLength={200}
                placeholder="Optional"
                onChange={(event) => updateForm({ location: event.target.value })}
              />
            </label>
            <label>
              <span>Project statement</span>
              <textarea
                value={form.projectStatement}
                maxLength={1200}
                rows={4}
                placeholder="Optional. Leave blank rather than publishing placeholder copy."
                onChange={(event) => updateForm({ projectStatement: event.target.value })}
              />
            </label>
            {form.projectFeatured &&
            (form.visibility !== "public" || !form.showCoverPublicly) ? (
              <p className="v2-admin-warning" role="status">
                Featured projects appear publicly only when the album is public
                and its public-safe cover is enabled.
              </p>
            ) : null}
          </fieldset>
          <button className="button primary" type="submit" disabled={busy}>
            <Save size={16} /> {busy ? "Saving…" : "Save album"}
          </button>
          {selected && selected.visibility === "locked" && !selected.deletedAt ? (
            <PasscodesPanel key={selected.id} albumId={selected.id} />
          ) : null}
        </form>
        <section className="v2-admin-card">
          <h2>Album library</h2>
          {albumsResource.loading ? <p role="status">Loading albums…</p> : null}
          <div className="v2-admin-list">
            {albums.map((album) => (
              <article key={album.id} className={album.deletedAt ? "is-deleted" : ""}>
                <button className="v2-admin-list-main" type="button" onClick={() => edit(album)}>
                  <strong>{album.title}</strong>
                  <span>
                    {album.visibility} · {album.photoCount} photos · {album.categoryName || "Uncategorized"}
                    {album.projectFeatured ? " · featured project" : ""}
                    {album.presentationMode === "editorial" ? " · editorial" : ""}
                  </span>
                </button>
                {album.deletedAt ? (
                  <button className="icon-button" type="button" title="Restore album" onClick={() => void restore(album)} disabled={busy}>
                    <RotateCcw size={17} />
                  </button>
                ) : (
                  <button className="icon-button danger-text" type="button" title="Delete album" onClick={() => setDeleteTarget(album)} disabled={busy}>
                    <Trash2 size={17} />
                  </button>
                )}
              </article>
            ))}
            {!albumsResource.loading && albums.length === 0 ? <p>No albums have been created.</p> : null}
          </div>
        </section>
      </div>
      <AdminDialog
        open={Boolean(deleteTarget)}
        title="Move album to recoverable deletion?"
        busy={busy}
        confirmLabel="Delete album"
        onClose={() => setDeleteTarget(null)}
        onConfirm={remove}
      >
        <p>The album will disappear publicly now. Its known records and media remain recoverable for 30 days.</p>
      </AdminDialog>
    </div>
  );
}

function PasscodesPanel({ albumId }: { albumId: string }) {
  const resource = useAdminResource(() => listAlbumPasscodes(albumId), [albumId]);
  const [label, setLabel] = useState("Album access");
  const [passcode, setPasscode] = useState("");
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<PasscodeRecord | null>(null);
  const createKey = useStableIdempotencyKey();
  const passcodes = resource.data?.passcodes || [];

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusyId("new");
    setError("");
    try {
      await createAlbumPasscodeV2(
        albumId,
        label,
        passcode,
        createKey.getOrCreate(),
      );
      createKey.reset();
      setPasscode("");
      await resource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Passcode could not be created.");
    } finally {
      setBusyId("");
    }
  }

  async function toggle(item: PasscodeRecord, active: boolean) {
    setBusyId(item.id);
    setError("");
    try {
      await setAlbumPasscodeActiveV2(albumId, item.id, active);
      await resource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Passcode could not be updated.");
    } finally {
      setBusyId("");
    }
  }

  async function remove() {
    if (!deleteTarget) return;
    const item = deleteTarget;
    setBusyId(item.id);
    setError("");
    try {
      await deleteAlbumPasscodeV2(albumId, item.id);
      await resource.reload();
      setDeleteTarget(null);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Passcode could not be deleted.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="v2-nested-card">
      <h3><KeyRound size={17} /> Passcodes</h3>
      <form className="v2-inline-form" onSubmit={create}>
        <input aria-label="Passcode label" value={label} maxLength={100} onChange={(event) => {
          createKey.reset();
          setLabel(event.target.value);
        }} />
        <input aria-label="New passcode" type="password" minLength={8} maxLength={128} value={passcode} required onChange={(event) => {
          createKey.reset();
          setPasscode(event.target.value);
        }} />
        <button className="button" type="submit" disabled={busyId === "new"}>Add</button>
      </form>
      {error || resource.error ? <p className="v2-admin-error" role="alert">{error || resource.error}</p> : null}
      {passcodes.map((item) => (
        <div className="v2-passcode-row" key={item.id}>
          <span><strong>{item.label}</strong><small>{item.hashVersion === "sha256-legacy" ? "Legacy · upgrades on use" : "Scrypt"}</small></span>
          <label className="v2-check-row">
            <input type="checkbox" checked={item.active} disabled={busyId === item.id} onChange={(event) => void toggle(item, event.target.checked)} />
            <span>{item.active ? "Active" : "Paused"}</span>
          </label>
          <button className="icon-button danger-text" type="button" title="Delete passcode" disabled={busyId === item.id} onClick={() => setDeleteTarget(item)}>
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      <AdminDialog
        open={Boolean(deleteTarget)}
        title="Revoke this passcode permanently?"
        busy={Boolean(deleteTarget && busyId === deleteTarget.id)}
        confirmLabel="Revoke passcode"
        onClose={() => setDeleteTarget(null)}
        onConfirm={remove}
      >
        <p>
          <strong>{deleteTarget?.label}</strong> will stop opening this album
          immediately. This credential cannot be restored or recreated by
          retrying its original submission.
        </p>
      </AdminDialog>
    </section>
  );
}
