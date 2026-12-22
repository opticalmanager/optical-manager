import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo/site";

const PRIVATE_PATHS = [
  "/api/",
  "/admin/",
  "/shop/",
  "/owner/",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/offline",
];

/** AI answer engines are explicitly welcome — this is the AEO/GEO surface. */
const AI_AGENTS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "PerplexityBot",
  "ClaudeBot",
  "Claude-User",
  "Google-Extended",
  "Applebot-Extended",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
      { userAgent: AI_AGENTS, allow: "/", disallow: PRIVATE_PATHS },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
