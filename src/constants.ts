import type { HomeContent } from "./types";

export const OWNER_EMAIL = import.meta.env.VITE_OWNER_EMAIL || "OWNER_EMAIL_HERE";
export const SITE_NAME = "Matthew Stock";
export const FUNCTIONS_REGION = import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION || "us-central1";

export const PUBLIC_CATEGORY_PRESETS = [
  "Music Events",
  "Sports",
  "Portraits",
  "Events",
  "Concerts",
  "Creative",
] as const;

export const DEFAULT_HOME_CONTENT: HomeContent = {
  siteName: SITE_NAME,
  introNavLabel: "Intro",
  galleryNavLabel: "Gallery",
  loginLabel: "Login",
  heroKicker: "Southern California Photographer",
  heroTitle: "Photography Portfolio",
  heroTitleSizeDesktop: "8",
  heroTitleSizeMobile: "5",
  heroIntro: "Sports, portraits, events, concerts, and creative visual storytelling shaped for clients, teams, artists, and families.",
  heroButtonLabel: "Browse Albums",
  heroImageAlt: "A signature photograph representing the photographer's work",
  highlightsButtonLabel: "View Highlights",
  highlightsKicker: "Featured Work",
  highlightsTitle: "A rotating edit of motion, atmosphere, and portrait detail.",
  highlightsIntro: "Selected photographs from the public homepage collection, arranged as a visual first impression before the full client and event galleries.",
  galleryKicker: "Client Galleries",
  galleryTitle: "Albums",
  albumSearchPlaceholder: "Album name",
  allCategoriesLabel: "All categories",
  noAlbumsTitle: "No albums found",
  noAlbumsBody: "Adjust the filters or add albums from the dashboard.",
  aboutKicker: "About",
  aboutTitle: "Photography built around presence, pace, and honest moments.",
  aboutTitleSizeDesktop: "4.4",
  aboutTitleSizeMobile: "3",
  aboutBody:
    "I'm a Southern California photographer focused on sports, portraits, events, concerts, and creative visual storytelling.",
  instagramLabel: "Instagram placeholder",
  emailLabel: "Email placeholder",
  bookingLabel: "Booking inquiry placeholder",
  footerNote: "Some galleries are public; others are protected for clients and guests.",
};

export const ROLE_LABELS = {
  owner: "Owner",
  admin: "Admin",
  trusted: "Trusted User",
  limited: "Limited User",
} as const;

export const MONTHS = [
  { value: 1, label: "January" },
  { value: 2, label: "February" },
  { value: 3, label: "March" },
  { value: 4, label: "April" },
  { value: 5, label: "May" },
  { value: 6, label: "June" },
  { value: 7, label: "July" },
  { value: 8, label: "August" },
  { value: 9, label: "September" },
  { value: 10, label: "October" },
  { value: 11, label: "November" },
  { value: 12, label: "December" },
] as const;
