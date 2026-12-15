import type { Category } from "./types";

const dateFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const shortFmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

/** `YYYY-MM-DD` dates are calendar days; read them in UTC so they never shift a day. */
const parse = (v: string) => new Date(v.length === 10 ? `${v}T00:00:00Z` : v);

export function formatDate(v: string | null | undefined) {
  if (!v) return "—";
  const d = parse(v);
  return v.length === 10 ? dateFmt.format(new Date(d.getTime() + d.getTimezoneOffset() * 60_000)) : dateFmt.format(d);
}

export function formatShort(v: string | null | undefined) {
  if (!v) return "—";
  const d = parse(v);
  return shortFmt.format(v.length === 10 ? new Date(d.getTime() + d.getTimezoneOffset() * 60_000) : d);
}

export function relative(v: string | null | undefined) {
  if (!v) return "never";
  const diff = (parse(v).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return "just now";
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  return formatDate(v);
}

export const CATEGORY_LABEL: Record<Category, string> = {
  feature: "Feature",
  performance: "Performance",
  architecture: "Architecture",
  bug_fix: "Bug fix",
  integration: "Integration",
  infrastructure: "Infrastructure",
  testing: "Testing",
  security: "Security",
  other: "Other",
};

export function localTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** Today as `YYYY-MM-DD` in the given IANA zone. */
export function today(tz = localTimezone()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
