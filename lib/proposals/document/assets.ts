import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * The approved design's files, read from proposal-template/ on the server (never sent
 * anywhere). next.config.ts includes these folders in the download routes' Vercel bundle
 * (outputFileTracingIncludes), so they exist there at the same path.
 */
// The files are bundled through next.config.ts (outputFileTracingIncludes), so the reads below
// tell Turbopack not to trace them itself (it would take in the whole project).
export const TEMPLATE_DIR = path.join(process.cwd(), "proposal-template");

export const FONT_FILES = {
  light: path.join(TEMPLATE_DIR, "fonts", "Poppins-Light.ttf"),
  regular: path.join(TEMPLATE_DIR, "fonts", "Poppins-Regular.ttf"),
  medium: path.join(TEMPLATE_DIR, "fonts", "Poppins-Medium.ttf"),
  bold: path.join(TEMPLATE_DIR, "fonts", "Poppins-Bold.ttf"),
} as const;

export const IMAGE_FILES = {
  bgCover: path.join(TEMPLATE_DIR, "assets", "bg_cover.jpg"),
  bgLight: path.join(TEMPLATE_DIR, "assets", "bg_light_f.jpg"),
  bgPanel: path.join(TEMPLATE_DIR, "assets", "bg_panel.jpg"),
  logoF: path.join(TEMPLATE_DIR, "assets", "finapt-f-logo.png"),
  wordmark: path.join(TEMPLATE_DIR, "assets", "finapt-wordmark-white.png"),
  // the 7 icons of the reference, rendered once (Font Awesome 6 Free, see assets/icons/README.md)
  building: path.join(TEMPLATE_DIR, "assets", "icons", "building.png"),
  check: path.join(TEMPLATE_DIR, "assets", "icons", "check.png"),
  file: path.join(TEMPLATE_DIR, "assets", "icons", "file.png"),
  stamp: path.join(TEMPLATE_DIR, "assets", "icons", "stamp.png"),
  scale: path.join(TEMPLATE_DIR, "assets", "icons", "scale.png"),
  clock: path.join(TEMPLATE_DIR, "assets", "icons", "clock.png"),
  info: path.join(TEMPLATE_DIR, "assets", "icons", "info.png"),
} as const;

export type ImageName = keyof typeof IMAGE_FILES;

const dataCache = new Map<ImageName, string>();

/** An image as pptxgenjs wants it: "image/png;base64,…" (read once, then kept). */
export function imageData(name: ImageName): string {
  const hit = dataCache.get(name);
  if (hit) return hit;
  const file = IMAGE_FILES[name];
  const mime = file.endsWith(".png") ? "image/png" : "image/jpeg";
  const data = `${mime};base64,${readFileSync(/*turbopackIgnore: true*/ file).toString("base64")}`;
  dataCache.set(name, data);
  return data;
}
