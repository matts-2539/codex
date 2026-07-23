import {
  FolderKanban,
  FileText,
  Home,
  Images,
  LayoutDashboard,
  Tags,
  UploadCloud,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { useAuth } from "../contexts/AuthContext";

export type AdminTab = "overview" | "albums" | "uploads" | "home" | "content" | "categories" | "users";

const tabs: Array<{ id: AdminTab; label: string; icon: ReactNode }> = [
  { id: "overview", label: "Overview", icon: <LayoutDashboard size={18} /> },
  { id: "albums", label: "Albums", icon: <FolderKanban size={18} /> },
  { id: "uploads", label: "Uploads", icon: <UploadCloud size={18} /> },
  { id: "home", label: "Homepage Images", icon: <Images size={18} /> },
  { id: "content", label: "Website Text", icon: <FileText size={18} /> },
  { id: "categories", label: "Categories", icon: <Tags size={18} /> },
  { id: "users", label: "Users", icon: <Users size={18} /> },
];

export function AdminLayout({
  activeTab,
  onTabChange,
  children,
}: {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  children: ReactNode;
}) {
  const { profile } = useAuth();

  return (
    <main className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-sidebar-heading">
          <Home size={18} />
          <span>Dashboard</span>
        </div>
        <div className="admin-profile">
          <strong>{profile?.displayName || profile?.email}</strong>
          <span>{profile?.role}</span>
        </div>
        <nav className="admin-tabs" aria-label="Dashboard sections">
          {tabs.map((tab) => (
            <button
              className={activeTab === tab.id ? "active" : ""}
              type="button"
              key={tab.id}
              onClick={() => onTabChange(tab.id)}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </nav>
      </aside>
      <section className="admin-content">{children}</section>
    </main>
  );
}
