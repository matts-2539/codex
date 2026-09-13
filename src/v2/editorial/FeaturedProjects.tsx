import { ArrowUpRight, ImageOff } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { AlbumSummary, ProjectLayoutRole } from "../public/types";
import { canonicalAlbumPath } from "../public/utils";
import { selectFeaturedProjects } from "./projectSelection";

interface FeaturedProjectsProps {
  albums: AlbumSummary[];
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
}

const FALLBACK_ROLES: ProjectLayoutRole[] = [
  "lead",
  "portrait",
  "pair",
  "pair",
  "wide",
  "portrait",
];

function resolvedRole(album: AlbumSummary, index: number) {
  if (album.projectLayoutRole && album.projectLayoutRole !== "auto") {
    return album.projectLayoutRole;
  }
  if (album.coverWidth && album.coverHeight) {
    const ratio = album.coverWidth / album.coverHeight;
    if (index === 0 && ratio >= 1.15) return "lead";
    if (ratio <= 0.86) return "portrait";
    if (ratio >= 1.42) return "wide";
    return "pair";
  }
  return FALLBACK_ROLES[index] || "wide";
}

function ProjectCover({ album, eager }: { album: AlbumSummary; eager: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!album.coverUrl || failed) {
    return (
      <span className="ev2-project-card__missing" role="img" aria-label="Cover unavailable">
        <ImageOff aria-hidden="true" />
      </span>
    );
  }
  return (
    <img
      src={album.coverUrl}
      alt={`Cover photograph for ${album.title}`}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

export function FeaturedProjects({
  albums,
  loading = false,
  error = "",
  onRetry,
}: FeaturedProjectsProps) {
  const projects = selectFeaturedProjects(albums);
  if (!loading && !error && projects.length === 0) return null;
  return (
    <section className="ev2-projects" id="projects" aria-labelledby="ev2-projects-title">
      <header className="ev2-section-heading">
        <p>Projects</p>
        <h2 id="ev2-projects-title">Selected bodies of work</h2>
      </header>

      {loading ? (
        <div className="ev2-projects__loading" aria-label="Loading projects" aria-busy="true">
          <span />
          <span />
          <span />
        </div>
      ) : error ? (
        <div className="pv2-state pv2-state--error" role="alert">
          <ImageOff aria-hidden="true" />
          <h3>Projects could not be loaded</h3>
          <p>{error}</p>
          {onRetry ? (
            <button className="pv2-button pv2-button--outline" type="button" onClick={onRetry}>
              Try again
            </button>
          ) : null}
        </div>
      ) : (
        <div className="ev2-project-grid">
          {projects.map((album, index) => {
            const role = resolvedRole(album, index);
            const summary = album.projectStatement || album.description;
            return (
              <article className={`ev2-project-card ev2-project-card--${role}`} key={album.id}>
                <Link to={canonicalAlbumPath(album)} aria-label={`Open project ${album.title}`}>
                  <figure>
                    <ProjectCover album={album} eager={index === 0} />
                  </figure>
                  <div className="ev2-project-card__copy">
                    <div>
                      <span>{album.location || album.categoryName || "Project"}</span>
                      <span>{album.year}</span>
                    </div>
                    <h3>{album.title}</h3>
                    {summary ? <p>{summary}</p> : null}
                    <span className="ev2-project-card__open">
                      View project <ArrowUpRight aria-hidden="true" />
                    </span>
                  </div>
                </Link>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
