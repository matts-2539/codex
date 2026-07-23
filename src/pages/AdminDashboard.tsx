import { useState } from "react";
import { AdminLayout, type AdminTab } from "../admin/AdminLayout";
import { AlbumManager } from "../admin/AlbumManager";
import { CategoryManager } from "../admin/CategoryManager";
import { DashboardOverview } from "../admin/DashboardOverview";
import { HomepageImageManager } from "../admin/HomepageImageManager";
import { SiteContentManager } from "../admin/SiteContentManager";
import { UploadManager } from "../admin/UploadManager";
import { UserManager } from "../admin/UserManager";

export function AdminDashboard() {
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");

  return (
    <AdminLayout activeTab={activeTab} onTabChange={setActiveTab}>
      {activeTab === "overview" ? <DashboardOverview /> : null}
      {activeTab === "albums" ? <AlbumManager /> : null}
      {activeTab === "uploads" ? <UploadManager /> : null}
      {activeTab === "home" ? <HomepageImageManager /> : null}
      {activeTab === "content" ? <SiteContentManager /> : null}
      {activeTab === "categories" ? <CategoryManager /> : null}
      {activeTab === "users" ? <UserManager /> : null}
    </AdminLayout>
  );
}
