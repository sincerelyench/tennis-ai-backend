import path from "path";

export function dataDir() {
  return (
    String(process.env.COACH_DATA_DIR || "").trim() ||
    path.join(process.cwd(), ".data")
  );
}

export function basePath() {
  const raw = process.env.COACH_BASE_PATH ?? "/coach";
  const trimmed = raw.replace(/\/$/, "");
  return trimmed === "/" ? "" : trimmed;
}

export function withBase(href: string) {
  const b = basePath();
  if (!b) return href.startsWith("/") ? href : `/${href}`;
  if (!href || href === "/") return b || "/";
  return `${b}${href.startsWith("/") ? href : `/${href}`}`;
}
