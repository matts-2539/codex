import { GallerySection } from "../components/GallerySection";
import { AboutContact } from "../components/portfolio/AboutContact";
import { FeaturedHighlights } from "../components/portfolio/FeaturedHighlights";
import { PortfolioFooter } from "../components/portfolio/PortfolioFooter";
import { PortfolioHero } from "../components/portfolio/PortfolioHero";
import { SectionBlurTransition } from "../components/portfolio/SectionBlurTransition";
import { useHomeContent } from "../hooks/useHomeContent";

export function HomePage() {
  const content = useHomeContent();

  return (
    <main>
      <PortfolioHero
        kicker={content.heroKicker}
        title={content.heroTitle}
        titleSizeDesktop={content.heroTitleSizeDesktop}
        titleSizeMobile={content.heroTitleSizeMobile}
        intro={content.heroIntro}
        primaryLabel={content.heroButtonLabel}
        secondaryLabel={content.highlightsButtonLabel}
        heroImageAlt={content.heroImageAlt}
      />
      <SectionBlurTransition />
      <FeaturedHighlights
        kicker={content.highlightsKicker}
        title={content.highlightsTitle}
        intro={content.highlightsIntro}
      />
      <SectionBlurTransition />
      <GallerySection
        kicker={content.galleryKicker}
        title={content.galleryTitle}
        searchPlaceholder={content.albumSearchPlaceholder}
        allCategoriesLabel={content.allCategoriesLabel}
        emptyTitle={content.noAlbumsTitle}
        emptyBody={content.noAlbumsBody}
      />
      <SectionBlurTransition />
      <AboutContact
        kicker={content.aboutKicker}
        title={content.aboutTitle}
        titleSizeDesktop={content.aboutTitleSizeDesktop}
        titleSizeMobile={content.aboutTitleSizeMobile}
        body={content.aboutBody}
        instagramLabel={content.instagramLabel}
        emailLabel={content.emailLabel}
        bookingLabel={content.bookingLabel}
      />
      <PortfolioFooter siteName={content.siteName} note={content.footerNote} />
    </main>
  );
}
