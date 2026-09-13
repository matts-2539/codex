import { Copy, Link2, Plus, RotateCcw, Save, Shield, Trash2, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAuth } from "../../contexts/AuthContext";
import type { AccessGrant } from "../core/contracts";
import { AdminDialog } from "./AdminDialog";
import {
  createAdminUser,
  deleteAdminUser,
  listAdminAlbums,
  listAdminCategories,
  listAdminUsers,
  resendAdminInvitation,
  restoreAdminUser,
  updateAdminUser,
  type AdminUser,
} from "./adminApi";
import { useAdminResource } from "./useAdminResource";
import { useStableIdempotencyKey } from "./useStableIdempotencyKey";

type EditableRole = "admin" | "trusted" | "limited";

interface UserForm {
  uid?: string;
  email: string;
  displayName: string;
  role: EditableRole;
  disabled: boolean;
  grants: Array<Pick<AccessGrant, "type" | "resourceId">>;
}

interface SetupLinkState {
  value: string;
  userLabel: string;
}

const emptyUser = (): UserForm => ({
  email: "",
  displayName: "",
  role: "limited",
  disabled: false,
  grants: [],
});

export function AdminUsersPage() {
  const { isOwner } = useAuth();
  const usersResource = useAdminResource(listAdminUsers);
  const albumsResource = useAdminResource(() => listAdminAlbums(false));
  const categoriesResource = useAdminResource(listAdminCategories);
  const [form, setForm] = useState<UserForm>(emptyUser);
  const [deleteTarget, setDeleteTarget] = useState<AdminUser | null>(null);
  const [setupLink, setSetupLink] = useState<SetupLinkState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const createKey = useStableIdempotencyKey();
  const users = usersResource.data?.users || [];
  const albums = albumsResource.data?.albums || [];
  const categories = categoriesResource.data?.categories || [];

  function edit(user: (typeof users)[number]) {
    if (user.role === "owner" || user.deletedAt) return;
    setForm({
      uid: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role as EditableRole,
      disabled: user.disabled,
      grants: user.grants.filter((grant) => grant.active).map(({ type, resourceId }) => ({ type, resourceId })),
    });
    setError("");
    setMessage("");
    setSetupLink(null);
    createKey.reset();
  }

  function updateForm(patch: Partial<UserForm>) {
    createKey.reset();
    setForm((current) => ({ ...current, ...patch }));
  }

  function toggleGrant(type: AccessGrant["type"], resourceId?: string) {
    const key = `${type}:${resourceId || ""}`;
    createKey.reset();
    setForm((current) => {
      const has = current.grants.some((grant) => `${grant.type}:${grant.resourceId || ""}` === key);
      return {
        ...current,
        grants: has
          ? current.grants.filter((grant) => `${grant.type}:${grant.resourceId || ""}` !== key)
          : [...current.grants, { type, resourceId }],
      };
    });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (form.role === "admin" && !isOwner) {
      setError("Only the owner can grant the administrator role.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (form.uid) {
        await updateAdminUser({
          uid: form.uid,
          displayName: form.displayName,
          role: form.role,
          disabled: form.disabled,
          grants: form.role === "admin" ? [] : form.grants,
        });
        setMessage("User and grants updated.");
        setSetupLink(null);
      } else {
        const response = await createAdminUser({
          email: form.email,
          displayName: form.displayName,
          role: form.role,
          grants: form.role === "admin" ? [] : form.grants,
          idempotencyKey: createKey.getOrCreate(),
        });
        createKey.reset();
        if (response.setupLink) {
          setSetupLink({
            value: response.setupLink,
            userLabel: form.displayName || form.email,
          });
        } else {
          setSetupLink(null);
        }
        setMessage(
          response.invitationSent
            ? "User created and setup email sent."
            : response.setupLink
              ? "User created. No email was sent; securely copy the setup link below."
              : "User created. No email was sent and no setup link was returned. Generate a new setup link from the account list.",
        );
      }
      setForm(emptyUser());
      await usersResource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "User could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function resend(userId: string) {
    const user = users.find((item) => item.id === userId);
    setBusy(true);
    setError("");
    setMessage("");
    setSetupLink(null);
    try {
      const response = await resendAdminInvitation(userId);
      if (response.setupLink) {
        setSetupLink({
          value: response.setupLink,
          userLabel: user?.displayName || user?.email || "managed user",
        });
      }
      setMessage(
        response.invitationSent
          ? "Password-setup email sent."
          : response.setupLink
            ? "No email was sent. A new setup link is ready to copy below."
            : "No email was sent and the setup-link service returned no link.",
      );
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Invitation could not be resent.");
    } finally {
      setBusy(false);
    }
  }

  async function copySetupLink() {
    if (!setupLink) return;
    setError("");
    if (!window.isSecureContext || !navigator.clipboard?.writeText) {
      setError("Secure clipboard access is unavailable. Open the admin over HTTPS and generate a new setup link.");
      return;
    }
    try {
      await navigator.clipboard.writeText(setupLink.value);
      setSetupLink(null);
      setMessage("Setup link copied. Share it with the intended user through a trusted private channel.");
    } catch {
      setError("The setup link could not be copied. Check clipboard permission and try again.");
    }
  }

  async function remove() {
    if (!deleteTarget) return;
    setBusy(true);
    setError("");
    try {
      await deleteAdminUser(deleteTarget.id);
      setDeleteTarget(null);
      if (form.uid === deleteTarget.id) setForm(emptyUser());
      setMessage("User disabled and moved to recoverable deletion for 30 days.");
      setSetupLink(null);
      await usersResource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "User could not be deleted.");
    } finally {
      setBusy(false);
    }
  }

  async function restore(user: AdminUser) {
    setBusy(true);
    setError("");
    setMessage("");
    setSetupLink(null);
    try {
      const response = await restoreAdminUser(user.id);
      setMessage(response.restored ? "User restored and re-enabled." : "User was already active.");
      await usersResource.reload();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "User could not be restored.");
    } finally {
      setBusy(false);
    }
  }

  const hasGlobal = form.grants.some((grant) => grant.type === "global");

  return (
    <div className="v2-admin-page">
      <header className="v2-admin-page-header">
        <div>
          <p className="section-kicker">Identity and grants</p>
          <h1>Users</h1>
          <p>Account creation does not send email. Copy a server-issued setup link only when one is returned, then share it through a trusted private channel.</p>
        </div>
        <button className="button ghost" type="button" onClick={() => {
          setForm(emptyUser());
          createKey.reset();
          setSetupLink(null);
          setError("");
          setMessage("");
        }}><Plus size={16} /> New user</button>
      </header>
      {error || usersResource.error ? <p className="v2-admin-error" role="alert">{error || usersResource.error}</p> : null}
      {categoriesResource.data?.truncated ? (
        <p className="v2-admin-error" role="alert">Only the first 200 categories are available for grants. Reduce the category count before changing trusted-user access.</p>
      ) : null}
      {message ? <p className="v2-admin-success" role="status">{message}</p> : null}
      {setupLink ? (
        <section className="v2-admin-card v2-setup-link-card" aria-live="polite">
          <div>
            <Link2 size={18} aria-hidden="true" />
            <span>
              <strong>Manual setup link for {setupLink.userLabel}</strong>
              <small>The secret is not displayed or saved here. It disappears after copying or dismissing.</small>
            </span>
          </div>
          <div className="v2-admin-header-actions">
            <button className="button primary" type="button" onClick={() => void copySetupLink()}>
              <Copy size={16} /> Copy setup link
            </button>
            <button className="button ghost" type="button" onClick={() => setSetupLink(null)}>
              <X size={16} /> Dismiss
            </button>
          </div>
        </section>
      ) : null}
      <div className="v2-admin-split">
        <form className="v2-admin-card v2-admin-form" onSubmit={save}>
          <h2>{form.uid ? "Edit user" : "Create managed user"}</h2>
          <label>
            <span>Email</span>
            <input type="email" value={form.email} disabled={Boolean(form.uid)} required onChange={(event) => updateForm({ email: event.target.value })} />
          </label>
          <label>
            <span>Display name</span>
            <input value={form.displayName} maxLength={160} required onChange={(event) => updateForm({ displayName: event.target.value })} />
          </label>
          <label>
            <span>Role</span>
            <select value={form.role} onChange={(event) => updateForm({ role: event.target.value as EditableRole })}>
              {isOwner ? <option value="admin">Administrator</option> : null}
              <option value="trusted">Trusted viewer</option>
              <option value="limited">Limited viewer</option>
            </select>
          </label>
          {form.uid ? (
            <label className="v2-check-row">
              <input type="checkbox" checked={form.disabled} onChange={(event) => updateForm({ disabled: event.target.checked })} />
              <span>Disable account</span>
            </label>
          ) : null}
          {form.role !== "admin" ? (
            <>
              {form.role === "trusted" ? (
                <fieldset className="v2-grant-fieldset">
                  <legend>Broad access</legend>
                  <label className="v2-check-row">
                    <input type="checkbox" checked={hasGlobal} onChange={() => toggleGrant("global")} />
                    <span>All current and future albums</span>
                  </label>
                  <strong>Categories</strong>
                  {categories.map((category) => (
                    <label className="v2-check-row" key={category.id}>
                      <input
                        type="checkbox"
                        disabled={hasGlobal}
                        checked={form.grants.some((grant) => grant.type === "category" && grant.resourceId === category.id)}
                        onChange={() => toggleGrant("category", category.id)}
                      />
                      <span>{category.name}</span>
                    </label>
                  ))}
                </fieldset>
              ) : null}
              <fieldset className="v2-grant-fieldset">
                <legend>Specific albums</legend>
                {albums.map((album) => (
                  <label className="v2-check-row" key={album.id}>
                    <input
                      type="checkbox"
                      disabled={hasGlobal}
                      checked={form.grants.some((grant) => grant.type === "album" && grant.resourceId === album.id)}
                      onChange={() => toggleGrant("album", album.id)}
                    />
                    <span>{album.title}</span>
                  </label>
                ))}
              </fieldset>
            </>
          ) : <p>Administrators receive management access by role. Only the owner can grant or remove this role.</p>}
          <button className="button primary" type="submit" disabled={busy}><Save size={16} /> {busy ? "Saving…" : "Save user"}</button>
        </form>
        <section className="v2-admin-card">
          <h2>Managed accounts</h2>
          <div className="v2-admin-list">
            {users.map((user) => (
              <article key={user.id} className={user.deletedAt ? "is-deleted" : ""}>
                <button className="v2-admin-list-main" type="button" onClick={() => edit(user)} disabled={user.role === "owner" || Boolean(user.deletedAt)}>
                  <strong>{user.displayName || user.email}</strong>
                  <span>
                    {user.role} · {user.deletedAt
                      ? `recoverable until ${formatShortDate(user.recoverableUntil)}`
                      : user.disabled
                        ? "disabled"
                        : "active"} · {user.grants.filter((grant) => grant.active).length} grants
                  </span>
                </button>
                {user.role === "owner" ? <Shield size={17} aria-label="Owner account" /> : (
                  user.deletedAt ? (
                    <button
                      className="icon-button"
                      type="button"
                      title="Restore user"
                      aria-label={`Restore ${user.displayName || user.email}`}
                      disabled={busy || (user.role === "admin" && !isOwner)}
                      onClick={() => void restore(user)}
                    >
                      <RotateCcw size={16} />
                    </button>
                  ) : (
                    <>
                      <button
                        className="icon-button"
                        type="button"
                        title="Generate password setup link"
                        aria-label={`Generate password setup link for ${user.displayName || user.email}`}
                        disabled={busy || (user.role === "admin" && !isOwner)}
                        onClick={() => void resend(user.id)}
                      >
                        <Link2 size={16} />
                      </button>
                      <button
                        className="icon-button danger-text"
                        type="button"
                        title="Delete user"
                        aria-label={`Delete ${user.displayName || user.email}`}
                        disabled={busy || (user.role === "admin" && !isOwner)}
                        onClick={() => setDeleteTarget(user)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </>
                  )
                )}
              </article>
            ))}
          </div>
        </section>
      </div>
      <AdminDialog
        open={Boolean(deleteTarget)}
        title="Delete managed user?"
        busy={busy}
        confirmLabel="Delete user"
        onClose={() => setDeleteTarget(null)}
        onConfirm={remove}
      >
        <p>The account is disabled immediately. Its profile and grants remain recoverable for 30 days; reconciliation failures remain visible as a retryable job.</p>
      </AdminDialog>
    </div>
  );
}

function formatShortDate(value?: number) {
  if (!value || !Number.isFinite(value)) return "the recovery deadline";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
}
