import { ArrowLeft, Images } from "lucide-react";
import { Link } from "react-router-dom";
import { usePageSeo } from "./seo";
import type { PublicSiteContent } from "./types";

export function NotFoundPage({
  content,
  albumMissing = false,
}: {
  content: PublicSiteContent;
  albumMissing?: boolean;
}) {
  usePageSeo({
    title: `${albumMissing ? "Album not found" : "Page not found"} · ${content.siteName}`,
    description: "The requested page could not be found.",
    noIndex: true,
  });

  return (
    <main className="pv2-not-found">
      <Images aria-hidden="true" />
      <p className="pv2-eyebrow">404 · Outside the frame</p>
      <h1>{albumMissing ? "This album is not available" : "That page is out of view"}</h1>
      <p>
        {albumMissing
          ? "The link may have changed, or the album may no longer be published."
          : "The address may be incomplete or the page may have moved."}
      </p>
      <div>
        <Link className="pv2-button" to="/">
          <ArrowLeft aria-hidden="true" />
          Return home
        </Link>
        <Link className="pv2-button pv2-button--outline" to="/#albums">
          Browse albums
        </Link>
      </div>
    </main>
  );
}
