import { Camera } from "lucide-react";
import { GallerySection } from "../components/GallerySection";
import { HomepageCycle } from "../components/HomepageCycle";
import { useHomeContent } from "../hooks/useHomeContent";

export function HomePage() {
  const content = useHomeContent();

  return (
    <main>
      <section className="hero" id="intro">
        <div className="hero-grid">
          <div className="hero-content">
            <p className="section-kicker">{content.heroKicker}</p>
            <h1>{content.heroTitle}</h1>
            <p>{content.heroIntro}</p>
            <button
              className="button hero-button"
              type="button"
              onClick={() => document.getElementById("gallery")?.scrollIntoView({ behavior: "smooth" })}
            >
              <Camera size={17} />
              {content.heroButtonLabel}
            </button>
          </div>
          <HomepageCycle label={content.photoLogLabel} caption={content.photoLogCaption} />
        </div>
      </section>
      <GallerySection
        kicker={content.galleryKicker}
        title={content.galleryTitle}
        searchPlaceholder={content.albumSearchPlaceholder}
        allCategoriesLabel={content.allCategoriesLabel}
        emptyTitle={content.noAlbumsTitle}
        emptyBody={content.noAlbumsBody}
      />
    </main>
  );
}
