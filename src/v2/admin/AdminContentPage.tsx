import { Save } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { SiteContentV2 } from "../core/contracts";
import { getAdminSiteContent, updateAdminSiteContent } from "./adminApi";
import { useAdminResource } from "./useAdminResource";

const emptyContent: SiteContentV2 = {
  schemaVersion: 2,
  siteName: "",
  introNavLabel: "",
  highlightsNavLabel: "",
  galleryNavLabel: "",
  aboutNavLabel: "",
  loginLabel: "",
  heroKicker: "",
  heroTitle: "",
  heroTitleSizeDesktop: "8",
  heroTitleSizeMobile: "5",
  heroIntro: "",
  heroButtonLabel: "",
  heroImageAlt: "",
  highlightsMode: "masonry",
  highlightsButtonLabel: "",
  highlightsKicker: "",
  highlightsTitle: "",
  highlightsIntro: "",
  galleryKicker: "",
  galleryTitle: "",
  galleryIntro: "",
  albumSearchLabel: "",
  albumSearchPlaceholder: "",
  categoryFilterLabel: "",
  monthFilterLabel: "",
  allCategoriesLabel: "",
  noAlbumsTitle: "",
  noAlbumsBody: "",
  aboutKicker: "",
  aboutTitle: "",
  aboutTitleSizeDesktop: "4.4",
  aboutTitleSizeMobile: "3",
  aboutBody: "",
  instagramLabel: "",
  instagramUrl: "",
  emailLabel: "",
  emailUrl: "",
  bookingLabel: "",
  bookingUrl: "",
  footerNote: "",
  seoTitle: "",
  seoDescription: "",
  seoImageUrl: "",
};

export function AdminContentPage() {
  const resource = useAdminResource(getAdminSiteContent);
  const [draft, setDraft] = useState<SiteContentV2 | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const form = draft ?? resource.data?.content ?? emptyContent;

  function field<K extends keyof SiteContentV2>(name: K, value: SiteContentV2[K]) {
    setDraft((current) => ({
      ...(current ?? resource.data?.content ?? emptyContent),
      [name]: value,
    }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await updateAdminSiteContent(form);
      setDraft(response.content);
      setMessage("Site content published.");
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "Site content could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  if (resource.loading) return <div className="v2-admin-state" role="status">Loading site content…</div>;

  return (
    <div className="v2-admin-page">
      <header className="v2-admin-page-header">
        <div>
          <p className="section-kicker">Editorial controls</p>
          <h1>Site content</h1>
          <p>Every field maps to a named public element and is validated server-side.</p>
        </div>
      </header>
      {error || resource.error ? <p className="v2-admin-error" role="alert">{error || resource.error}</p> : null}
      {message ? <p className="v2-admin-success" role="status">{message}</p> : null}
      <form className="v2-admin-content-form" onSubmit={save}>
        <section className="v2-admin-card v2-admin-form">
          <h2>Navigation</h2>
          <label><span>Home link</span><input required maxLength={100} value={form.introNavLabel} onChange={(event) => field("introNavLabel", event.target.value)} /></label>
          <label><span>Highlights link</span><input required maxLength={100} value={form.highlightsNavLabel} onChange={(event) => field("highlightsNavLabel", event.target.value)} /></label>
          <label><span>Albums link</span><input required maxLength={100} value={form.galleryNavLabel} onChange={(event) => field("galleryNavLabel", event.target.value)} /></label>
          <label><span>About link</span><input required maxLength={100} value={form.aboutNavLabel} onChange={(event) => field("aboutNavLabel", event.target.value)} /></label>
          <label><span>Sign-in link</span><input required maxLength={100} value={form.loginLabel} onChange={(event) => field("loginLabel", event.target.value)} /></label>
        </section>
        <section className="v2-admin-card v2-admin-form">
          <h2>Brand and opening</h2>
          <label><span>Site name</span><input required maxLength={120} value={form.siteName} onChange={(event) => field("siteName", event.target.value)} /></label>
          <label><span>Hero kicker</span><input required maxLength={160} value={form.heroKicker} onChange={(event) => field("heroKicker", event.target.value)} /></label>
          <label><span>Hero title</span><textarea required maxLength={300} rows={3} value={form.heroTitle} onChange={(event) => field("heroTitle", event.target.value)} /></label>
          <label><span>Hero title size · desktop (rem)</span><input required type="number" min="3" max="8.5" step="0.1" value={form.heroTitleSizeDesktop} onChange={(event) => field("heroTitleSizeDesktop", event.target.value)} /></label>
          <label><span>Hero title size · mobile (rem)</span><input required type="number" min="2" max="5.5" step="0.1" value={form.heroTitleSizeMobile} onChange={(event) => field("heroTitleSizeMobile", event.target.value)} /></label>
          <label><span>Hero introduction</span><textarea required maxLength={500} rows={5} value={form.heroIntro} onChange={(event) => field("heroIntro", event.target.value)} /></label>
          <label><span>Hero button</span><input required maxLength={100} value={form.heroButtonLabel} onChange={(event) => field("heroButtonLabel", event.target.value)} /></label>
          <label><span>Hero image alt text</span><input required maxLength={500} value={form.heroImageAlt} onChange={(event) => field("heroImageAlt", event.target.value)} /></label>
        </section>
        <section className="v2-admin-card v2-admin-form">
          <h2>Highlights and albums</h2>
          <label>
            <span>Highlights presentation</span>
            <select value={form.highlightsMode} onChange={(event) => field("highlightsMode", event.target.value as SiteContentV2["highlightsMode"])}>
              <option value="masonry">Masonry</option>
              <option value="rotation">Rotation</option>
            </select>
          </label>
          <label><span>Highlights kicker</span><input required maxLength={160} value={form.highlightsKicker} onChange={(event) => field("highlightsKicker", event.target.value)} /></label>
          <label><span>Highlights title</span><input required maxLength={240} value={form.highlightsTitle} onChange={(event) => field("highlightsTitle", event.target.value)} /></label>
          <label><span>Highlights introduction</span><textarea required maxLength={500} rows={4} value={form.highlightsIntro} onChange={(event) => field("highlightsIntro", event.target.value)} /></label>
          <label><span>Highlights button</span><input required maxLength={100} value={form.highlightsButtonLabel} onChange={(event) => field("highlightsButtonLabel", event.target.value)} /></label>
          <label><span>Albums kicker</span><input required maxLength={160} value={form.galleryKicker} onChange={(event) => field("galleryKicker", event.target.value)} /></label>
          <label><span>Albums title</span><input required maxLength={240} value={form.galleryTitle} onChange={(event) => field("galleryTitle", event.target.value)} /></label>
          <label><span>Albums introduction</span><textarea required maxLength={500} rows={4} value={form.galleryIntro} onChange={(event) => field("galleryIntro", event.target.value)} /></label>
        </section>
        <section className="v2-admin-card v2-admin-form">
          <h2>Album discovery</h2>
          <label><span>Search field label</span><input required maxLength={100} value={form.albumSearchLabel} onChange={(event) => field("albumSearchLabel", event.target.value)} /></label>
          <label><span>Search placeholder</span><input required maxLength={160} value={form.albumSearchPlaceholder} onChange={(event) => field("albumSearchPlaceholder", event.target.value)} /></label>
          <label><span>Category filter label</span><input required maxLength={100} value={form.categoryFilterLabel} onChange={(event) => field("categoryFilterLabel", event.target.value)} /></label>
          <label><span>Month filter label</span><input required maxLength={100} value={form.monthFilterLabel} onChange={(event) => field("monthFilterLabel", event.target.value)} /></label>
          <label><span>All-categories option</span><input required maxLength={100} value={form.allCategoriesLabel} onChange={(event) => field("allCategoriesLabel", event.target.value)} /></label>
          <label><span>No-results heading</span><input required maxLength={160} value={form.noAlbumsTitle} onChange={(event) => field("noAlbumsTitle", event.target.value)} /></label>
          <label><span>No-results message</span><textarea required maxLength={500} rows={3} value={form.noAlbumsBody} onChange={(event) => field("noAlbumsBody", event.target.value)} /></label>
        </section>
        <section className="v2-admin-card v2-admin-form">
          <h2>About and contact</h2>
          <label><span>About kicker</span><input required maxLength={160} value={form.aboutKicker} onChange={(event) => field("aboutKicker", event.target.value)} /></label>
          <label><span>About title</span><input required maxLength={240} value={form.aboutTitle} onChange={(event) => field("aboutTitle", event.target.value)} /></label>
          <label><span>About title size · desktop (rem)</span><input required type="number" min="1.8" max="5.5" step="0.1" value={form.aboutTitleSizeDesktop} onChange={(event) => field("aboutTitleSizeDesktop", event.target.value)} /></label>
          <label><span>About title size · mobile (rem)</span><input required type="number" min="1.6" max="4" step="0.1" value={form.aboutTitleSizeMobile} onChange={(event) => field("aboutTitleSizeMobile", event.target.value)} /></label>
          <label><span>About body</span><textarea required maxLength={4000} rows={7} value={form.aboutBody} onChange={(event) => field("aboutBody", event.target.value)} /></label>
          <ContactField label="Instagram" text={form.instagramLabel} url={form.instagramUrl} onText={(value) => field("instagramLabel", value)} onUrl={(value) => field("instagramUrl", value)} />
          <ContactField label="Email" text={form.emailLabel} url={form.emailUrl} onText={(value) => field("emailLabel", value)} onUrl={(value) => field("emailUrl", value)} placeholder="mailto:…" />
          <ContactField label="Booking" text={form.bookingLabel} url={form.bookingUrl} onText={(value) => field("bookingLabel", value)} onUrl={(value) => field("bookingUrl", value)} />
          <label><span>Footer note</span><textarea required maxLength={500} rows={3} value={form.footerNote} onChange={(event) => field("footerNote", event.target.value)} /></label>
        </section>
        <section className="v2-admin-card v2-admin-form">
          <h2>Search metadata</h2>
          <label><span>SEO title</span><input required maxLength={70} value={form.seoTitle} onChange={(event) => field("seoTitle", event.target.value)} /></label>
          <label><span>SEO description</span><textarea required minLength={70} maxLength={180} rows={4} value={form.seoDescription} onChange={(event) => field("seoDescription", event.target.value)} /></label>
          <label><span>Social preview image URL</span><input type="url" maxLength={500} placeholder="https://…" value={form.seoImageUrl} onChange={(event) => field("seoImageUrl", event.target.value)} /></label>
          <button className="button primary" type="submit" disabled={busy}><Save size={16} /> {busy ? "Publishing…" : "Publish content"}</button>
        </section>
      </form>
    </div>
  );
}

function ContactField({
  label,
  text,
  url,
  onText,
  onUrl,
  placeholder = "https://…",
}: {
  label: string;
  text: string;
  url: string;
  onText: (value: string) => void;
  onUrl: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <fieldset className="v2-contact-field">
      <legend>{label}</legend>
      <label><span>Link label</span><input required maxLength={100} value={text} onChange={(event) => onText(event.target.value)} /></label>
      <label><span>Destination</span><input maxLength={500} placeholder={placeholder} value={url} onChange={(event) => onUrl(event.target.value)} /></label>
    </fieldset>
  );
}
