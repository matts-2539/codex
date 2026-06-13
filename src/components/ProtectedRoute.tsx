import { Navigate, useLocation } from "react-router-dom";
import type { ReactElement } from "react";
import { useAuth } from "../contexts/AuthContext";
import { LoadingState } from "./LoadingState";

export function ProtectedAdminRoute({ children }: { children: ReactElement }) {
  const { loading, isAdmin } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingState label="Checking account access" />;
  if (!isAdmin) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return children;
}
