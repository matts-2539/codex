import { Camera, Grid2X2, LayoutDashboard, LogIn, LogOut } from "lucide-react";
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

  function goTo(sectionId: string) {
    if (location.pathname !== "/") {
      navigate(`/#${sectionId}`);
      setTimeout(() => scrollToSection(sectionId), 80);
      return;
    }
    scrollToSection(sectionId);
  }

  return (
    <header className="site-nav">
      <Link className="brand" to="/" aria-label="Home">
        <span className="brand-mark">
          <Camera size={18} />
        </span>
        <span>{content.siteName}</span>
      </Link>
      <nav className="nav-actions" aria-label="Primary">
        <button
          className="nav-icon"
          type="button"
          onClick={() => goTo("gallery")}
          title={content.galleryNavLabel}
          aria-label={content.galleryNavLabel}
        >
          <Grid2X2 size={18} />
        </button>
        {isAdmin ? (
          <Link className="nav-icon" to="/admin" title="Dashboard" aria-label="Dashboard">
            <LayoutDashboard size={18} />
          </Link>
        ) : null}
        {firebaseUser ? (
          <button className="nav-icon" type="button" onClick={logout} title="Sign out" aria-label="Sign out">
            <LogOut size={18} />
          </button>
        ) : (
          <Link className="login-pill" to="/login">
            <LogIn size={16} />
            <span>{content.loginLabel}</span>
          </Link>
        )}
      </nav>
    </header>
  );
}
