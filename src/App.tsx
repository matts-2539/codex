import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import { LoadingState } from "./components/LoadingState";
import { ProtectedAdminRoute } from "./components/ProtectedRoute";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { LoginPage } from "./pages/LoginPage";
import {
  getProductionPublicAdapter,
  PublicV2Router,
  type PublicSiteContent,
} from "./v2/public";

const AdminV2App = lazy(() =>
  import("./v2/admin/AdminV2App").then((module) => ({
    default: module.AdminV2App,
  })),
);
const EditorialPublicRouter = lazy(() =>
  import("./v2/editorial").then((module) => ({
    default: module.EditorialPublicRouter,
  })),
);
const LegacyNavigation = lazy(() =>
  import("./components/Navigation").then((module) => ({
    default: module.Navigation,
  })),
);
const LegacyHomePage = lazy(() =>
  import("./pages/HomePage").then((module) => ({ default: module.HomePage })),
);
const LegacyAlbumPage = lazy(() =>
  import("./pages/AlbumPage").then((module) => ({ default: module.AlbumPage })),
);
export function App() {
  return (
    <BrowserRouter>
      <AppErrorBoundary>
        <AuthProvider>
          {import.meta.env.VITE_APP_VARIANT === "legacy" ? (
            <LegacyApplication />
          ) : (
            <GalleryV2Application />
          )}
        </AuthProvider>
      </AppErrorBoundary>
    </BrowserRouter>
  );
}

function GalleryV2Application() {
  const adapter = getProductionPublicAdapter();
  const { firebaseUser, profile } = useAuth();
  const [content, setContent] = useState<Partial<PublicSiteContent>>();
  const editorialDesign = import.meta.env.VITE_PUBLIC_DESIGN === "editorial";

  useEffect(() => {
    const controller = new AbortController();
    adapter
      .getSiteContent(controller.signal)
      .then((nextContent) => {
        if (!controller.signal.aborted) setContent(nextContent);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.warn("Public site content could not be loaded.", error);
      });
    return () => controller.abort();
  }, [adapter]);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/admin/*"
        element={<SecureAdminApplication />}
      />
      <Route
        path="/*"
        element={
          editorialDesign ? (
            <Suspense fallback={<LoadingState label="Opening editorial gallery…" />}>
              <EditorialPublicRouter
                api={adapter.api}
                content={content}
                identity={{
                  signedIn: Boolean(firebaseUser),
                  displayName: profile?.displayName || firebaseUser?.displayName || undefined,
                }}
              />
            </Suspense>
          ) : (
            <PublicV2Router
              api={adapter.api}
              content={content}
              identity={{
                signedIn: Boolean(firebaseUser),
                displayName: profile?.displayName || firebaseUser?.displayName || undefined,
              }}
            />
          )
        }
      />
    </Routes>
  );
}

function LegacyApplication() {
  return (
    <Suspense fallback={<LoadingState label="Loading gallery" />}>
      <LegacyNavigation />
      <Routes>
        <Route path="/" element={<LegacyHomePage />} />
        <Route path="/album/:albumId" element={<LegacyAlbumPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/admin/*"
          element={<SecureAdminApplication />}
        />
      </Routes>
    </Suspense>
  );
}

function SecureAdminApplication() {
  return (
    <ProtectedAdminRoute>
      <Suspense fallback={<LoadingState label="Loading administration" />}>
        <AdminV2App />
      </Suspense>
    </ProtectedAdminRoute>
  );
}
