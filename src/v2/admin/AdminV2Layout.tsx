import {
  Activity,
  Camera,
  ExternalLink,
  FileText,
  FolderKanban,
  Gauge,
  Home,
  Images,
  LogOut,
  Tags,
  UploadCloud,
  Users,
} from "lucide-react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { getFirebaseEnvironmentLabel } from "../core/writeSafety";

const links = [
  { to: "/admin", label: "Overview", icon: Gauge, end: true },
  { to: "/admin/albums", label: "Albums", icon: FolderKanban },
  { to: "/admin/photos", label: "Photographs", icon: Camera },
  { to: "/admin/uploads", label: "Uploads", icon: UploadCloud },
  { to: "/admin/homepage", label: "Homepage", icon: Images },
  { to: "/admin/content", label: "Site content", icon: FileText },
  { to: "/admin/categories", label: "Categories", icon: Tags },
  { to: "/admin/users", label: "Users", icon: Users },
  { to: "/admin/operations", label: "Operations", icon: Activity },
] as const;

export function AdminV2Layout() {
  const { logout, profile } = useAuth();

  return (
    <main className="v2-admin-shell">
      <aside className="v2-admin-sidebar">
        <div className="v2-admin-brand">
          <Home size={18} />
          <span>Gallery control room</span>
        </div>
        <div className="v2-admin-profile">
          <strong>{profile?.displayName || profile?.email || "Administrator"}</strong>
          <span>{profile?.role || "Loading role"}</span>
        </div>
        <nav aria-label="Administration">
          {links.map((link) => {
            const Icon = link.icon;
            return (
            <NavLink key={link.to} to={link.to} end={"end" in link ? link.end : false}>
              <Icon size={18} aria-hidden="true" />
              <span>{link.label}</span>
            </NavLink>
            );
          })}
        </nav>
        <div className="v2-admin-sidebar-actions">
          <a className="button ghost" href="/" target="_blank" rel="noreferrer">
            <ExternalLink size={16} aria-hidden="true" />
            View site
          </a>
          <button className="button ghost" type="button" onClick={() => void logout()}>
            <LogOut size={16} aria-hidden="true" />
            Sign out
          </button>
        </div>
        <p className="v2-environment-badge" role="status">
          {getFirebaseEnvironmentLabel()}
        </p>
      </aside>
      <section className="v2-admin-main">
        <Outlet />
      </section>
    </main>
  );
}
