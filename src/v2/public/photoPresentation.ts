import type { MediaProjection } from "./types";

export function resolveEditorialPhotoRole(item: MediaProjection, index: number) {
  if (item.displayRole && item.displayRole !== "auto") return item.displayRole;
  const ratio = item.height > 0 ? item.width / item.height : 1;
  if (index === 0) return "full";
  if (ratio >= 1.45) return index % 5 === 0 ? "full" : "wide";
  if (ratio <= 0.82) return "pair";
  return index % 4 === 0 ? "inset" : "wide";
}
