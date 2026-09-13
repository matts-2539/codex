import { Navigate, Route, Routes } from "react-router-dom";
import { AdminV2Layout } from "./AdminV2Layout";
import { AdminOverviewPage } from "./AdminOverviewPage";
import { AdminAlbumsPage } from "./AdminAlbumsPage";
import { AdminCategoriesPage } from "./AdminCategoriesPage";
import { AdminContentPage } from "./AdminContentPage";
import { AdminHomepagePage } from "./AdminHomepagePage";
import { AdminOperationsPage } from "./AdminOperationsPage";
import { AdminPhotosPage } from "./AdminPhotosPage";
import { AdminUploadsPage } from "./AdminUploadsPage";
import { AdminUsersPage } from "./AdminUsersPage";
import "./admin-v2.css";

export function AdminV2App() {
  return (
    <Routes>
      <Route element={<AdminV2Layout />}>
        <Route index element={<AdminOverviewPage />} />
        <Route path="albums" element={<AdminAlbumsPage />} />
        <Route path="photos" element={<AdminPhotosPage />} />
        <Route path="uploads" element={<AdminUploadsPage />} />
        <Route path="homepage" element={<AdminHomepagePage />} />
        <Route path="content" element={<AdminContentPage />} />
        <Route path="categories" element={<AdminCategoriesPage />} />
        <Route path="users" element={<AdminUsersPage />} />
        <Route path="operations" element={<AdminOperationsPage />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  );
}
