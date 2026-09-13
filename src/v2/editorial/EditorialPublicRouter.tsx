import { Route, Routes } from "react-router-dom";
import { AlbumPage } from "../public/AlbumPage";
import { useHashScroll } from "../public/hooks";
import { NotFoundPage } from "../public/NotFoundPage";
import type { PublicSiteContent, PublicV2RouterProps } from "../public/types";
import { DEFAULT_PUBLIC_CONTENT } from "../public/types";
import { isSafeContactHref } from "../public/utils";
import { EditorialHomePage } from "./EditorialHomePage";
import { EditorialNavigation } from "./EditorialNavigation";
import "../public/public-v2.css";
import "./editorial-v2.css";

function HashScroll() {
  useHashScroll();
  return null;
}

function EditorialFooter({ content }: { content: PublicSiteContent }) {
  return (
    <footer className="ev2-footer">
      <strong>{content.siteName}</strong>
      <p>Projects, albums, and private client galleries.</p>
      <span>© {new Date().getFullYear()} · All photographs remain the property of their creator.</span>
    </footer>
  );
}

export function EditorialPublicRouter({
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
  const showContact = content.contactLinks.some(
    (link) => link.label.trim() && isSafeContactHref(link.href),
  );

  return (
    <div className={`pv2 ev2 ${className}`.trim()}>
      <HashScroll />
      <a className="pv2-skip-link" href="#ev2-content">Skip to content</a>
      <EditorialNavigation
        siteName={content.siteName}
        identity={identity}
        loginPath={loginPath}
        showContact={showContact}
      />
      <div id="ev2-content" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<EditorialHomePage api={api} content={content} />} />
          <Route
            path="/album/:albumId"
            element={
              <AlbumPage
                api={api}
                content={content}
                identity={identity}
                loginPath={loginPath}
                design="editorial"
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
                design="editorial"
              />
            }
          />
          <Route path="*" element={<NotFoundPage content={content} />} />
        </Routes>
      </div>
      <EditorialFooter content={content} />
    </div>
  );
}
