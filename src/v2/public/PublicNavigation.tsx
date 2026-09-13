import { LogIn, Menu, UserRound, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import type { PublicSiteContent, PublicViewerIdentity } from "./types";

interface PublicNavigationProps {
  content: PublicSiteContent;
  identity?: PublicViewerIdentity;
  loginPath: string;
}

export function PublicNavigation({
  content,
  identity,
  loginPath,
}: PublicNavigationProps) {
  const location = useLocation();
  const [menuState, setMenuState] = useState({ open: false, locationKey: "" });
  const open = menuState.open && menuState.locationKey === location.key;
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setMenuState({ open: false, locationKey: location.key });
      requestAnimationFrame(() => menuButtonRef.current?.focus());
    }
    function handlePointerDown(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !navRef.current?.contains(event.target) &&
        !menuButtonRef.current?.contains(event.target)
      ) {
        setMenuState({ open: false, locationKey: location.key });
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [location.key, open]);

  function closeMenu() {
    setMenuState({ open: false, locationKey: location.key });
  }

  return (
    <header className="pv2-nav">
      <Link className="pv2-nav__brand" to="/" aria-label={`${content.siteName}, home`}>
        <span aria-hidden="true">S</span>
        <strong>{content.siteName}</strong>
      </Link>
      <button
        className="pv2-nav__menu-button"
        type="button"
        ref={menuButtonRef}
        aria-label={open ? "Close navigation" : "Open navigation"}
        aria-expanded={open}
        aria-controls="pv2-public-navigation"
        onClick={() =>
          setMenuState((current) => ({
            open: current.locationKey === location.key ? !current.open : true,
            locationKey: location.key,
          }))
        }
      >
        {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
      </button>
      <nav
        className={`pv2-nav__links ${open ? "is-open" : ""}`}
        id="pv2-public-navigation"
        aria-label="Primary navigation"
        ref={navRef}
      >
        <Link to="/" onClick={closeMenu}>{content.navHomeLabel}</Link>
        <Link to="/#highlights" onClick={closeMenu}>{content.navHighlightsLabel}</Link>
        <Link to="/#albums" onClick={closeMenu}>{content.navAlbumsLabel}</Link>
        <Link to="/#about" onClick={closeMenu}>{content.navAboutLabel}</Link>
        <Link
          className="pv2-nav__login"
          to={loginPath}
          onClick={closeMenu}
          aria-label={
            identity?.signedIn
              ? `Signed in${identity.displayName ? ` as ${identity.displayName}` : ""}`
              : content.loginLabel
          }
        >
          {identity?.signedIn ? <UserRound aria-hidden="true" /> : <LogIn aria-hidden="true" />}
          <span>{identity?.signedIn ? identity.displayName || "Account" : content.loginLabel}</span>
        </Link>
      </nav>
    </header>
  );
}
