import { Link } from "react-router-dom";

export function PortfolioFooter({ siteName, note }: { siteName: string; note: string }) {
  return (
    <footer className="portfolio-footer">
      <strong>{siteName}</strong>
      <span>© {new Date().getFullYear()}</span>
      <span>{note}</span>
      <Link to="/login">Login</Link>
    </footer>
  );
}
