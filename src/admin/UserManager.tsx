import { Edit3, Save, Shield, Trash2, UserPlus } from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { ConfirmModal } from "../components/ConfirmModal";
import { ROLE_LABELS } from "../constants";
import {
  createManagedUser,
  deleteManagedUser,
  updateManagedUser,
} from "../services/callables";
import { listenAlbums, listenAllCategories, listenUsers } from "../services/galleryService";
import type { Album, Category, GalleryUser, UserRole } from "../types";

type EditableRole = Exclude<UserRole, "owner">;

interface UserForm {
  uid: string;
  email: string;
  displayName: string;
  password: string;
  role: EditableRole;
  allAccess: boolean;
  allowedAlbumIds: string[];
  allowedCategoryIds: string[];
}

const emptyForm: UserForm = {
  uid: "",
  email: "",
  displayName: "",
  password: "",
  role: "limited",
  allAccess: false,
  allowedAlbumIds: [],
  allowedCategoryIds: [],
};

export function UserManager() {
  const [users, setUsers] = useState<GalleryUser[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState<UserForm>(emptyForm);
  const [deleteTarget, setDeleteTarget] = useState<GalleryUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const stops = [
      listenUsers(setUsers, () => setError("Users could not be loaded.")),
      listenAlbums(setAlbums),
      listenAllCategories(setCategories),
    ];
    return () => stops.forEach((stop) => stop());
  }, []);

  const selectedUser = useMemo(() => users.find((user) => user.id === form.uid) || null, [form.uid, users]);
  const isEditing = Boolean(form.uid);

  function reset() {
    setForm(emptyForm);
    setError("");
  }

  function editUser(user: GalleryUser) {
    if (user.role === "owner") return;
    setForm({
      uid: user.id,
      email: user.email,
      displayName: user.displayName,
      password: "",
      role: user.role as EditableRole,
      allAccess: user.allAccess,
      allowedAlbumIds: user.allowedAlbumIds || [],
      allowedCategoryIds: user.allowedCategoryIds || [],
    });
  }

  function toggleArray(field: "allowedAlbumIds" | "allowedCategoryIds", id: string) {
    setForm((current) => {
      const exists = current[field].includes(id);
      return {
        ...current,
        [field]: exists ? current[field].filter((item) => item !== id) : [...current[field], id],
      };
    });
  }

  function normalizedPayload() {
    if (form.role === "admin") {
      return { ...form, allAccess: true, allowedAlbumIds: [], allowedCategoryIds: [] };
    }
    if (form.role === "limited") {
      return { ...form, allAccess: false, allowedCategoryIds: [] };
    }
    return form;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const payload = normalizedPayload();

    try {
      if (isEditing) {
        await updateManagedUser({
          uid: payload.uid,
          displayName: payload.displayName,
          role: payload.role,
          allAccess: payload.allAccess,
          allowedAlbumIds: payload.allowedAlbumIds,
          allowedCategoryIds: payload.allowedCategoryIds,
        });
      } else {
        await createManagedUser({
          email: payload.email,
          displayName: payload.displayName,
          password: payload.password,
          role: payload.role,
          allAccess: payload.allAccess,
          allowedAlbumIds: payload.allowedAlbumIds,
          allowedCategoryIds: payload.allowedCategoryIds,
        });
      }
      reset();
    } catch (nextError) {
      console.warn(nextError);
      setError("User could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function removeUser() {
    if (!deleteTarget || deleteTarget.role === "owner") return;
    setBusy(true);
    try {
      await deleteManagedUser(deleteTarget.id);
      setDeleteTarget(null);
      if (form.uid === deleteTarget.id) reset();
    } catch (nextError) {
      console.warn(nextError);
      setError("User could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-panel two-column-admin">
      <section>
        <div className="admin-header-row">
          <div>
            <p className="section-kicker">Permissions</p>
            <h1>{isEditing ? "Edit User" : "Create User"}</h1>
          </div>
          <button className="button ghost" type="button" onClick={reset}>
            <UserPlus size={16} />
            New
          </button>
        </div>
        <form className="admin-form" onSubmit={submit}>
          <label className="stacked-field">
            <span>Email</span>
            <input
              type="email"
              value={form.email}
              disabled={isEditing}
              onChange={(event) => setForm({ ...form, email: event.target.value })}
              required
            />
          </label>
          <label className="stacked-field">
            <span>Display name</span>
            <input value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} />
          </label>
          {!isEditing ? (
            <label className="stacked-field">
              <span>Temporary password</span>
              <input
                type="password"
                minLength={8}
                value={form.password}
                onChange={(event) => setForm({ ...form, password: event.target.value })}
                required
              />
            </label>
          ) : null}
          <label className="stacked-field">
            <span>Role</span>
            <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as EditableRole })}>
              <option value="admin">Admin</option>
              <option value="trusted">Trusted User</option>
              <option value="limited">Limited User</option>
            </select>
          </label>
          {form.role === "trusted" ? (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={form.allAccess}
                onChange={(event) => setForm({ ...form, allAccess: event.target.checked })}
              />
              Access all current and future albums
            </label>
          ) : null}
          {form.role === "trusted" ? (
            <div className="checkbox-fieldset">
              <strong>Allowed categories</strong>
              {categories.map((category) => (
                <label className="checkbox-row" key={category.id}>
                  <input
                    type="checkbox"
                    checked={form.allowedCategoryIds.includes(category.id)}
                    onChange={() => toggleArray("allowedCategoryIds", category.id)}
                  />
                  {category.name}
                </label>
              ))}
            </div>
          ) : null}
          {form.role !== "admin" ? (
            <div className="checkbox-fieldset">
              <strong>Allowed albums</strong>
              {albums.map((album) => (
                <label className="checkbox-row" key={album.id}>
                  <input
                    type="checkbox"
                    checked={form.allowedAlbumIds.includes(album.id)}
                    onChange={() => toggleArray("allowedAlbumIds", album.id)}
                  />
                  {album.title}
                </label>
              ))}
            </div>
          ) : (
            <p className="muted-text">Admins have full dashboard access by role.</p>
          )}
          {selectedUser?.role === "owner" ? <p className="warning-text">Owner accounts cannot be edited here.</p> : null}
          {error ? <p className="error-text">{error}</p> : null}
          <button className="button primary" type="submit" disabled={busy}>
            <Save size={16} />
            Save user
          </button>
        </form>
      </section>
      <section className="admin-list">
        <h2>User List</h2>
        {users.map((user) => (
          <article className="list-row" key={user.id}>
            <span>
              <strong>{user.displayName || user.email}</strong>
              <small>
                {user.email} - {ROLE_LABELS[user.role]}
              </small>
            </span>
            <div className="row-actions">
              {user.role === "owner" ? <Shield size={17} /> : null}
              <button className="icon-button" type="button" onClick={() => editUser(user)} disabled={user.role === "owner"}>
                <Edit3 size={17} />
              </button>
              <button
                className="icon-button danger-text"
                type="button"
                onClick={() => setDeleteTarget(user)}
                disabled={user.role === "owner"}
              >
                <Trash2 size={17} />
              </button>
            </div>
          </article>
        ))}
      </section>
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete user?"
        body="This removes the Firebase Auth account and its gallery permissions. Owner accounts are protected and cannot be deleted here."
        confirmLabel="Delete user"
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={removeUser}
      />
    </div>
  );
}
