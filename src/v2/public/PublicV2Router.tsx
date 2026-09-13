import { Route, Routes } from "react-router-dom";
import { AlbumPage } from "./AlbumPage";
import { useHashScroll } from "./hooks";
import { HomePage } from "./HomePage";
import { NotFoundPage } from "./NotFoundPage";
import { PublicNavigation } from "./PublicNavigation";
import type { PublicSiteContent, PublicV2RouterProps } from "./types";
import { DEFAULT_PUBLIC_CONTENT } from "./types";
import "./public-v2.css";

function PublicFooter({ content }: { content: PublicSiteContent }) {
  return (
    <footer className="pv2-footer">
      <div>
        <strong>{content.siteName}</strong>
        <p>{content.footerNote}</p>
      </div>
      <p>© {new Date().getFullYear()} · All photographs remain the property of their creator.</p>
    </footer>
  );
}

function PublicHashScroll() {
  useHashScroll();
  return null;
}

/**
 * Route composition for use inside an existing BrowserRouter.
 *
 * It intentionally does not create a second router or import an Auth/Firebase
 * provider. The host owns those concerns and supplies the adapter and identity.
 */
export function PublicV2Router({
  api,
  content: contentOverrides,
  identity,
  loginPath = "/login",
  className = "",
}: PublicV2RouterProps) {
  const content: PublicSiteContent = {
    ...DEFAULT_PUBLIC_CONTENT,
    ...contentOverrides,
    contactLinks: contentOverrides?.contactLinks ?? DEFAULT_PUBLIC_CONTENT.contactLinks,
  };

  return (
    <div className={`pv2 ${className}`.trim()}>
      <PublicHashScroll />
      <a className="pv2-skip-link" href="#pv2-content">
        Skip to content
      </a>
      <PublicNavigation content={content} identity={identity} loginPath={loginPath} />
      <div id="pv2-content" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<HomePage api={api} content={content} />} />
          <Route
            path="/album/:albumId"
            element={
              <AlbumPage
                api={api}
                content={content}
                identity={identity}
                loginPath={loginPath}
              />
            }
          />
          <Route
            path="/album/:albumId/:slug"
            element={
              <AlbumPage
                api={api}
                content={content}
                identity={identity}
                loginPath={loginPath}
              />
            }
          />
          <Route path="*" element={<NotFoundPage content={content} />} />
        </Routes>
      </div>
      <PublicFooter content={content} />
    </div>
  );
}
