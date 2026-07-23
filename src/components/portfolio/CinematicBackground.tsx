export function CinematicBackground({ variant = "galaxy" }: { variant?: "galaxy" | "aurora" }) {
  return (
    <div className={`cinematic-background ${variant}`} aria-hidden="true">
      <span />
      <span />
      <span />
    </div>
  );
}
