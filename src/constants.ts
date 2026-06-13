import type { HomeContent } from "./types";

export const OWNER_EMAIL = import.meta.env.VITE_OWNER_EMAIL || "OWNER_EMAIL_HERE";
export const SITE_NAME = "Photographer Name";
export const FUNCTIONS_REGION = import.meta.env.VITE_FIREBASE_FUNCTIONS_REGION || "us-central1";

export const DEFAULT_HOME_CONTENT: HomeContent = {
  siteName: SITE_NAME,
  introNavLabel: "Intro",
  photoLogNavLabel: "Photo log",
  galleryNavLabel: "Gallery",
  loginLabel: "Login",
  heroKicker: "Photography Portfolio",
  heroTitle: "Quiet frames, live moments, full-resolution galleries.",
  heroIntro: "Replace this intro with the photographer's statement, booking note, or a short cinematic welcome.",
  heroButtonLabel: "View galleries",
  photoLogLabel: "Photo Log",
  photoLogCaption: "Selected work, rotating from the owner-managed homepage collection.",
  galleryKicker: "Gallery",
  galleryTitle: "Albums",
  albumSearchPlaceholder: "Album name",
  allCategoriesLabel: "All categories",
  noAlbumsTitle: "No albums found",
  noAlbumsBody: "Adjust the filters or add albums from the dashboard.",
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
