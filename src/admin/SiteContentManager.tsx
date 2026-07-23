import { Save } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { DEFAULT_HOME_CONTENT } from "../constants";
import { listenHomeContent, updateHomeContent } from "../services/galleryService";
import type { HomeContent } from "../types";

export function SiteContentManager() {
  const [form, setForm] = useState<HomeContent>(DEFAULT_HOME_CONTENT);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    return listenHomeContent(setForm, () => setError("Website text could not be loaded."));
  }, []);

  function setField(field: keyof HomeContent, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");

    try {
      await updateHomeContent(form);
      setMessage("Website text saved.");
    } catch (nextError) {
      console.warn(nextError);
      setError("Website text could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-panel">
      <div className="admin-header-row">
        <div>
          <p className="section-kicker">Website</p>
          <h1>Front Page Text</h1>
        </div>
      </div>
      <form className="admin-form site-content-form" onSubmit={submit}>
        <section className="content-editor-section">
          <h2>Navigation</h2>
          <label className="stacked-field">
            <span>Photographer or website name</span>
            <input value={form.siteName} onChange={(event) => setField("siteName", event.target.value)} required />
          </label>
          <div className="form-grid">
            <label className="stacked-field">
              <span>Gallery navigation label</span>
              <input
                value={form.galleryNavLabel}
                onChange={(event) => setField("galleryNavLabel", event.target.value)}
                required
              />
            </label>
            <label className="stacked-field">
              <span>Login label</span>
              <input value={form.loginLabel} onChange={(event) => setField("loginLabel", event.target.value)} required />
            </label>
          </div>
        </section>

        <section className="content-editor-section">
          <h2>Opening Section</h2>
          <label className="stacked-field">
            <span>Small heading</span>
            <input value={form.heroKicker} onChange={(event) => setField("heroKicker", event.target.value)} required />
          </label>
          <label className="stacked-field">
            <span>Main heading</span>
            <textarea value={form.heroTitle} onChange={(event) => setField("heroTitle", event.target.value)} required />
          </label>
          <div className="form-grid">
            <label className="stacked-field">
              <span>Desktop heading size</span>
              <input
                type="number"
                min="3"
                max="8.5"
                step="0.1"
                value={form.heroTitleSizeDesktop}
                onChange={(event) => setField("heroTitleSizeDesktop", event.target.value)}
                required
              />
            </label>
            <label className="stacked-field">
              <span>Mobile heading size</span>
              <input
                type="number"
                min="2"
                max="5.5"
                step="0.1"
                value={form.heroTitleSizeMobile}
                onChange={(event) => setField("heroTitleSizeMobile", event.target.value)}
                required
              />
            </label>
          </div>
          <p className="field-help">Use smaller numbers if a long headline is getting clipped.</p>
          <label className="stacked-field">
            <span>Introduction</span>
            <textarea value={form.heroIntro} onChange={(event) => setField("heroIntro", event.target.value)} required />
          </label>
          <div className="form-grid">
            <label className="stacked-field">
              <span>Gallery button</span>
              <input
                value={form.heroButtonLabel}
                onChange={(event) => setField("heroButtonLabel", event.target.value)}
                required
              />
            </label>
            <label className="stacked-field">
              <span>Highlights button</span>
              <input
                value={form.highlightsButtonLabel}
                onChange={(event) => setField("highlightsButtonLabel", event.target.value)}
                required
              />
            </label>
          </div>
          <label className="stacked-field">
            <span>Signature image description</span>
            <input
              value={form.heroImageAlt}
              onChange={(event) => setField("heroImageAlt", event.target.value)}
              required
            />
          </label>
        </section>

        <section className="content-editor-section">
          <h2>Highlights Section</h2>
          <div className="form-grid">
            <label className="stacked-field">
              <span>Small heading</span>
              <input
                value={form.highlightsKicker}
                onChange={(event) => setField("highlightsKicker", event.target.value)}
                required
              />
            </label>
            <label className="stacked-field">
              <span>Main heading</span>
              <input
                value={form.highlightsTitle}
                onChange={(event) => setField("highlightsTitle", event.target.value)}
                required
              />
            </label>
          </div>
          <label className="stacked-field">
            <span>Introduction</span>
            <textarea
              value={form.highlightsIntro}
              onChange={(event) => setField("highlightsIntro", event.target.value)}
              required
            />
          </label>
        </section>

        <section className="content-editor-section">
          <h2>Gallery Section</h2>
          <div className="form-grid">
            <label className="stacked-field">
              <span>Small heading</span>
              <input
                value={form.galleryKicker}
                onChange={(event) => setField("galleryKicker", event.target.value)}
                required
              />
            </label>
            <label className="stacked-field">
              <span>Main heading</span>
              <input value={form.galleryTitle} onChange={(event) => setField("galleryTitle", event.target.value)} required />
            </label>
            <label className="stacked-field">
              <span>Album search placeholder</span>
              <input
                value={form.albumSearchPlaceholder}
                onChange={(event) => setField("albumSearchPlaceholder", event.target.value)}
                required
              />
            </label>
            <label className="stacked-field">
              <span>All categories option</span>
              <input
                value={form.allCategoriesLabel}
                onChange={(event) => setField("allCategoriesLabel", event.target.value)}
                required
              />
            </label>
            <label className="stacked-field">
              <span>No albums heading</span>
              <input
                value={form.noAlbumsTitle}
                onChange={(event) => setField("noAlbumsTitle", event.target.value)}
                required
              />
            </label>
            <label className="stacked-field">
              <span>No albums message</span>
              <input
                value={form.noAlbumsBody}
                onChange={(event) => setField("noAlbumsBody", event.target.value)}
                required
              />
            </label>
          </div>
        </section>

        <section className="content-editor-section">
          <h2>About & Contact</h2>
          <div className="form-grid">
            <label className="stacked-field">
              <span>Small heading</span>
              <input
                value={form.aboutKicker}
                onChange={(event) => setField("aboutKicker", event.target.value)}
                required
              />
            </label>
            <label className="stacked-field">
              <span>Main heading</span>
              <input
                value={form.aboutTitle}
                onChange={(event) => setField("aboutTitle", event.target.value)}
                required
              />
            </label>
          </div>
          <div className="form-grid">
            <label className="stacked-field">
              <span>Desktop heading size</span>
              <input
                type="number"
                min="1.8"
                max="5.5"
                step="0.1"
                value={form.aboutTitleSizeDesktop}
                onChange={(event) => setField("aboutTitleSizeDesktop", event.target.value)}
                required
              />
            </label>
            <label className="stacked-field">
              <span>Mobile heading size</span>
              <input
                type="number"
                min="1.6"
                max="4"
                step="0.1"
                value={form.aboutTitleSizeMobile}
                onChange={(event) => setField("aboutTitleSizeMobile", event.target.value)}
                required
              />
            </label>
          </div>
          <p className="field-help">Use smaller numbers if the About heading feels too large.</p>
          <label className="stacked-field">
            <span>Bio</span>
            <textarea value={form.aboutBody} onChange={(event) => setField("aboutBody", event.target.value)} required />
          </label>
          <div className="form-grid">
            <label className="stacked-field">
              <span>Instagram placeholder</span>
              <input
                value={form.instagramLabel}
                onChange={(event) => setField("instagramLabel", event.target.value)}
                required
              />
            </label>
            <label className="stacked-field">
              <span>Email placeholder</span>
              <input value={form.emailLabel} onChange={(event) => setField("emailLabel", event.target.value)} required />
            </label>
            <label className="stacked-field">
              <span>Booking placeholder</span>
              <input
                value={form.bookingLabel}
                onChange={(event) => setField("bookingLabel", event.target.value)}
                required
              />
            </label>
            <label className="stacked-field">
              <span>Footer note</span>
              <input
                value={form.footerNote}
                onChange={(event) => setField("footerNote", event.target.value)}
                required
              />
            </label>
          </div>
        </section>

        {error ? <p className="error-text">{error}</p> : null}
        {message ? <p className="success-text">{message}</p> : null}
        <button className="button primary" type="submit" disabled={busy}>
          <Save size={16} />
          {busy ? "Saving..." : "Save website text"}
        </button>
      </form>
    </div>
  );
}
