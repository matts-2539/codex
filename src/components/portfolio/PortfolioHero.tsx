import { Camera, Images, Sparkles } from "lucide-react";
import type { CSSProperties } from "react";
import { HomepageFeature } from "../HomepageFeature";
import { CinematicBackground } from "./CinematicBackground";

function scrollTo(sectionId: string) {
  document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function PortfolioHero({
  kicker,
  title,
  titleSizeDesktop,
  titleSizeMobile,
  intro,
  primaryLabel,
  secondaryLabel,
  heroImageAlt,
}: {
  kicker: string;
  title: string;
  titleSizeDesktop: string;
  titleSizeMobile: string;
  intro: string;
  primaryLabel: string;
  secondaryLabel: string;
  heroImageAlt: string;
}) {
  const heroStyle = {
    "--hero-title-size-desktop": titleSizeDesktop,
    "--hero-title-size-mobile": titleSizeMobile,
  } as CSSProperties;

  return (
    <section className="portfolio-hero" id="intro" style={heroStyle}>
      <CinematicBackground />
      <div className="portfolio-hero-inner">
        <div className="hero-content">
          <p className="section-kicker">{kicker}</p>
          <h1>{title}</h1>
          <p>{intro}</p>
          <div className="hero-actions">
            <button className="button hero-button" type="button" onClick={() => scrollTo("gallery")}>
              <Camera size={17} />
              {primaryLabel}
            </button>
            <button className="button ghost" type="button" onClick={() => scrollTo("highlights")}>
              <Images size={17} />
              {secondaryLabel}
            </button>
          </div>
          <div className="hero-proof">
            <span>
              <Sparkles size={15} />
              Public and protected galleries
            </span>
            <span>Full-resolution delivery</span>
          </div>
        </div>
        <HomepageFeature alt={heroImageAlt} />
      </div>
    </section>
  );
}
