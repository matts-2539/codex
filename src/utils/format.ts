import { MONTHS } from "../constants";

export function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function sanitizeFilename(value: string) {
  const cleaned = value.trim().replace(/[^a-zA-Z0-9._-]+/g, "-");
  return cleaned || `upload-${Date.now()}`;
}

export function formatMonthYear(month: number, year: number) {
  const label = MONTHS.find((item) => item.value === Number(month))?.label || "Undated";
  return year ? `${label} ${year}` : label;
}

export function bytesToSize(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`;
}

export function currentYear() {
  return new Date().getFullYear();
}
