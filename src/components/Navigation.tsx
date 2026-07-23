import { Camera, Grid2X2, LayoutDashboard, LogIn, LogOut, Menu, Sparkles, UserRound, X } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useHomeContent } from "../hooks/useHomeContent";

function scrollToSection(sectionId: string) {
  document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function Navigation() {
  const navigate = useNavigate();
  const location = useLocation();
  const { firebaseUser, isAdmin, logout } = useAuth();
  const content = useHomeContent();
  const [menuOpen, setMenuOpen] = useState(false);

  function goTo(sectionId: string) {
    setMenuOpen(false);
    if (location.pathname !== "/") {
      navigate(`/#${sectionId}`);
      setTimeout(() => scrollToSection(sectionId), 80);
      return;
    }
    scrollToSection(sectionId);
  }

  async function signOutFromNav() {
    setMenuOpen(false);
    await logout();
  }

  return (
    <header className="site-nav">
      <Link className="brand" to="/" aria-label="Home">
        <span className="brand-mark">
          <Camera size={18} />
        </span>
        <span>{content.siteName}</span>
      </Link>
      <button
        className="menu-toggle"
        type="button"
        aria-label={menuOpen ? "Close menu" : "Open menu"}
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((current) => !current)}
      >
        {menuOpen ? <X size={22} /> : <Menu size={22} />}
      </button>
      <nav className={`nav-actions${menuOpen ? " open" : ""}`} aria-label="Primary">
        <button className="nav-link" type="button" onClick={() => goTo("intro")}>
          <span>Home</span>
        </button>
        <button className="nav-link" type="button" onClick={() => goTo("highlights")}>
          <Sparkles size={16} />
          <span>Highlights</span>
        </button>
        <button
          className="nav-link"
          type="button"
          onClick={() => goTo("gallery")}
          title={content.galleryNavLabel}
          aria-label={content.galleryNavLabel}
        >
          <Grid2X2 size={16} />
          <span>Albums</span>
        </button>
        <button className="nav-link" type="button" onClick={() => goTo("about")}>
          <UserRound size={16} />
          <span>About</span>
        </button>
        {isAdmin ? (
          <Link className="nav-link nav-admin-link" to="/admin" title="Dashboard" aria-label="Dashboard" onClick={() => setMenuOpen(false)}>
            <LayoutDashboard size={16} />
            <span>Admin</span>
          </Link>
        ) : null}
        {firebaseUser ? (
          <button className="nav-icon" type="button" onClick={() => void signOutFromNav()} title="Sign out" aria-label="Sign out">
            <LogOut size={18} />
          </button>
        ) : (
          <Link className="login-pill" to="/login" onClick={() => setMenuOpen(false)}>
            <LogIn size={16} />
            <span>{content.loginLabel}</span>
          </Link>
        )}
      </nav>
    </header>
  );
}
