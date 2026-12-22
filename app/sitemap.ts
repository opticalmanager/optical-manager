import type { MetadataRoute } from "next";
import { SITE_URL, PUBLIC_ROUTES, CONTENT_LAST_MODIFIED } from "@/lib/seo/site";

/**
 * Sitemap for the public marketing surface.
 *
 * `lastModified` is a fixed content date, never `new Date()` — a constantly
 * changing <lastmod> is a known crawl-budget anti-pattern.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_ROUTES.map((route) => ({
    url: `${SITE_URL}${route.path === "/" ? "" : route.path}`,
    lastModified: CONTENT_LAST_MODIFIED,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
