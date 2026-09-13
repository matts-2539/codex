import { useEffect } from "react";

export interface PageSeo {
  title: string;
  description: string;
  canonicalPath?: string;
  imageUrl?: string;
  noIndex?: boolean;
  type?: "website" | "article";
}

function ensureMeta(selector: string, attributes: Record<string, string>) {
  let element = document.head.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement("meta");
    Object.entries(attributes).forEach(([name, value]) => element?.setAttribute(name, value));
    document.head.append(element);
  }
  return element;
}

function setNamedMeta(name: string, content: string) {
  ensureMeta(`meta[name="${name}"]`, { name }).setAttribute("content", content);
}

function setPropertyMeta(property: string, content: string) {
  ensureMeta(`meta[property="${property}"]`, { property }).setAttribute("content", content);
}

function removeMeta(selector: string) {
  document.head.querySelector(selector)?.remove();
}

function setCanonical(href: string) {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "canonical";
    document.head.append(link);
  }
  link.href = href;
}

export function applyPageSeo(seo: PageSeo) {
  const canonical = new URL(seo.canonicalPath ?? window.location.pathname, window.location.origin).href;
  document.title = seo.title;
  setNamedMeta("description", seo.description);
  setNamedMeta("robots", seo.noIndex ? "noindex, nofollow" : "index, follow");
  setPropertyMeta("og:title", seo.title);
  setPropertyMeta("og:description", seo.description);
  setPropertyMeta("og:type", seo.type ?? "website");
  setPropertyMeta("og:url", canonical);
  setNamedMeta("twitter:card", seo.imageUrl ? "summary_large_image" : "summary");
  setNamedMeta("twitter:title", seo.title);
  setNamedMeta("twitter:description", seo.description);
  if (seo.imageUrl) {
    setPropertyMeta("og:image", seo.imageUrl);
    setNamedMeta("twitter:image", seo.imageUrl);
  } else {
    removeMeta('meta[property="og:image"]');
    removeMeta('meta[name="twitter:image"]');
  }
  setCanonical(canonical);
}

export function usePageSeo(seo: PageSeo) {
  const { canonicalPath, description, imageUrl, noIndex, title, type } = seo;
  useEffect(() => {
    applyPageSeo({ canonicalPath, description, imageUrl, noIndex, title, type });
  }, [canonicalPath, description, imageUrl, noIndex, title, type]);
}
