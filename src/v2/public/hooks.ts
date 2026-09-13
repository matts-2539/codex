import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function useReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    typeof window === "undefined"
      ? false
      : window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return reduced;
}

/**
 * Captures a shared passcode in memory and removes it from the visible URL
 * before the browser paints the next frame. The value is reset when the album
 * ID changes and is never persisted.
 */
export function useQueryCodeCapture(albumId: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const albumRef = useRef(albumId);
  const [capturedCode, setCapturedCode] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (albumRef.current !== albumId) {
      albumRef.current = albumId;
      queueMicrotask(() => setCapturedCode(null));
    }

    const params = new URLSearchParams(location.search);
    const code = params.get("code");
    if (!code) return;

    const normalized = code.trim();
    if (normalized) queueMicrotask(() => setCapturedCode(normalized));
    params.delete("code");
    const search = params.toString();
    const sanitizedLocation = {
      pathname: location.pathname,
      search: search ? `?${search}` : "",
      hash: location.hash,
    };

    // BrowserRouter has not always installed its navigate listener when a
    // descendant's first layout effect runs. Scrub the real address bar
    // synchronously, then reconcile router state on the next task.
    if (
      window.location.pathname === location.pathname &&
      window.location.search === location.search
    ) {
      window.history.replaceState(
        window.history.state,
        "",
        `${sanitizedLocation.pathname}${sanitizedLocation.search}${sanitizedLocation.hash}`,
      );
    }
    const timer = window.setTimeout(
      () => navigate(sanitizedLocation, { replace: true }),
      0,
    );
    return () => window.clearTimeout(timer);
  }, [albumId, location.hash, location.pathname, location.search, navigate]);

  const clearCapturedCode = useCallback(() => setCapturedCode(null), []);
  return { capturedCode, clearCapturedCode };
}

export function useBodyScrollLock(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return;
    const priorOverflow = document.body.style.overflow;
    const priorPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`;
    return () => {
      document.body.style.overflow = priorOverflow;
      document.body.style.paddingRight = priorPaddingRight;
    };
  }, [active]);
}

export function useDialogFocusTrap<T extends HTMLElement>(
  active: boolean,
  onEscape: () => void,
): RefObject<T | null> {
  const dialogRef = useRef<T>(null);
  const restoreTargetRef = useRef<HTMLElement | null>(null);
  const escapeRef = useRef(onEscape);

  useEffect(() => {
    escapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    if (!active) return;
    restoreTargetRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
      (element) => !element.hidden && element.getAttribute("aria-hidden") !== "true",
    );
    (focusable[0] ?? dialog).focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        escapeRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const candidates = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
        (element) => !element.hidden && !element.hasAttribute("disabled"),
      );
      if (candidates.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = candidates[0];
      const last = candidates[candidates.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      const restoreTarget = restoreTargetRef.current;
      requestAnimationFrame(() => {
        if (restoreTarget?.isConnected) restoreTarget.focus();
      });
    };
  }, [active]);

  return dialogRef;
}

export function useHashScroll() {
  const location = useLocation();
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (!location.hash) {
      window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
      return;
    }

    const id = decodeURIComponent(location.hash.slice(1));
    let completed = false;
    const scroll = () => {
      const target = document.getElementById(id);
      if (!target) return false;
      completed = true;
      target.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "start",
      });
      return true;
    };
    if (scroll()) return;

    const observer = new MutationObserver(() => {
      if (scroll()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timeout = window.setTimeout(() => observer.disconnect(), 2_000);
    return () => {
      if (!completed) observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, [location.hash, location.pathname, reducedMotion]);
}
