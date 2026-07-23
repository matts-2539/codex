import { CalendarDays, Instagram, Mail } from "lucide-react";
import type { CSSProperties } from "react";
import { CinematicBackground } from "./CinematicBackground";

export function AboutContact({
  kicker,
  title,
  titleSizeDesktop,
  titleSizeMobile,
  body,
  instagramLabel,
  emailLabel,
  bookingLabel,
}: {
  kicker: string;
  title: string;
  titleSizeDesktop: string;
  titleSizeMobile: string;
  body: string;
  instagramLabel: string;
  emailLabel: string;
  bookingLabel: string;
}) {
  const aboutStyle = {
    "--about-title-size-desktop": titleSizeDesktop,
    "--about-title-size-mobile": titleSizeMobile,
  } as CSSProperties;

  return (
    <section className="about-section" id="about" style={aboutStyle}>
      <CinematicBackground variant="aurora" />
      <div className="about-inner">
        <div>
          <p className="section-kicker">{kicker}</p>
          <h2>{title}</h2>
        </div>
        <div className="about-card">
          <p>{body}</p>
          <div className="contact-placeholders" aria-label="Contact placeholders">
            <span>
              <Instagram size={17} />
              {instagramLabel}
            </span>
            <span>
              <Mail size={17} />
              {emailLabel}
            </span>
            <span>
              <CalendarDays size={17} />
              {bookingLabel}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
