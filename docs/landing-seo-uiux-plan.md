# Landing Page — SEO / GEO / AEO & UI/UX Master Plan

| Field | Value |
|---|---|
| **Status** | Implemented — Phases 1–5 shipped; Phase 6 measurement pending |
| **Scope** | Public marketing surface: `app/page.tsx`, `app/layout.tsx`, `app/(legal)/*`, `components/landing/*`, `app/manifest.ts`, `proxy.ts`, `next.config.ts` |
| **Out of scope** | Authenticated app (`/shop/*`, `/owner/*`, `/admin/*`) — touched only where backwards compatibility requires it |
| **Audit date** | 2026-12-22 |
| **Evidence basis** | Original read-only audit of the working tree (every finding cites `file:line`), followed by implementation. See §11 for the shipped delta. |
| **Next.js version** | 16.2.4 (APIs below verified against `node_modules/next/dist/docs/`) |

---

**Contents**

- [1. Executive summary](#1-executive-summary)
- [2. Verified current state](#2-verified-current-state)
- [3. Phase roadmap](#3-phase-roadmap)
- [4. Phase 1 — Technical SEO foundation](#4-phase-1--technical-seo-foundation)
- [5. Phase 2 — Structured data & Answer Engine Optimisation](#5-phase-2--structured-data--answer-engine-optimisation)
- [6. Phase 3 — Generative Engine Optimisation (GEO)](#6-phase-3--generative-engine-optimisation-geo)
- [7. Phase 4 — UI/UX, motion budget & Core Web Vitals](#7-phase-4--uiux-motion-budget--core-web-vitals)
- [8. Phase 5 — Content depth & dedicated indexable pages](#8-phase-5--content-depth--dedicated-indexable-pages)
- [9. Phase 6 — Performance, Core Web Vitals & measurement](#9-phase-6--performance-core-web-vitals--measurement)
- [10. Sequencing summary](#10-sequencing-summary)

---


## 1. Executive summary

The landing page is visually strong but structurally **invisible to search engines and AI answer engines** in six independent ways:

1. **`/` is never prerendered.** `app/page.tsx:16` declares `export const dynamic = "force-dynamic"` and `app/page.tsx:19` awaits `getCurrentUser()`. Every crawler hit is a full server render with a Supabase round-trip — no static HTML, no CDN cache, TTFB bound to Supabase latency.
2. **No canonical, no OG/Twitter cards, no `metadataBase`.** `app/layout.tsx:13-35` declares only `title`, `description`, `icons`, `manifest`, `appleWebApp`. Sharing a link produces a bare URL; Google receives no canonical signal.
3. **No `sitemap.xml`, no `robots.txt`.** Neither `app/sitemap.ts` nor `app/robots.ts` exists anywhere in the repository.
4. **Zero structured data.** No JSON-LD of any type (Organization, WebSite, SoftwareApplication, Offer, FAQPage, BreadcrumbList) exists in the codebase.
5. **All 16 landing components are `"use client"` + framer-motion**, and `FadeIn`/`StaggerContainer` render at `opacity: 0` until hydration. Copy is present in the SSR HTML (so it is crawlable), but visual LCP is gated behind JavaScript, and no landing animation honours `prefers-reduced-motion`.
6. **Trust content conflicts with AGENTS.md rule 14 (zero mock data).** `HeroSection` displays a "trusted by" strip of five invented optical brands; `TestimonialsSection` displays three invented 5-star reviews. These **must not** be marked up as `Review`/`AggregateRating` (Google structured-data policy violation) and should be replaced with verifiable claims or real, permissioned customers.

**Expected outcome after the 6 phases:** a statically prerendered, canonically-addressed landing page with complete social cards, a valid sitemap/robots pair, truthful structured data, dedicated indexable pages for commercial keywords, an LLM-readable `llms.txt`, and measurably better Core Web Vitals — with zero changes to authenticated routes.

---

## 2. Verified current state

### 2.1 Rendering & delivery

| # | Finding | Evidence | Severity |
|---|---|---|---|
| R1 | `/` is forced dynamic; `getCurrentUser()` runs per request | `app/page.tsx:16`, `app/page.tsx:19-24` | **Critical** |
| R2 | The auth redirect for `/` already exists in the proxy, so the page-level check is redundant | `proxy.ts:252-261` | Info (unblocks the fix) |
| R3 | `next.config.ts` has no `poweredByHeader: false`, no `compress`, no `images` config | `next.config.ts` | Low |
| R4 | Hero video uses `preload="auto"` and a second `<source>` at `/api/video`, which streams the **same** `public/videos/hero-intro.mp4` | `HeroVideoPlayer.tsx:146-164`, `app/api/video/route.ts:6` | **High** (LCP/bandwidth) |
| R5 | `public/landing/hero-intro.mp4` duplicates `public/videos/hero-intro.mp4` and is referenced nowhere | repo-wide search: 0 references | Medium (dead asset, rule 12) |

### 2.2 Metadata & indexability

| # | Finding | Evidence | Severity |
|---|---|---|---|
| M1 | No `metadataBase` → relative OG/canonical URLs cannot resolve | `app/layout.tsx:13-35` | **Critical** |
| M2 | No `alternates.canonical` on `/` or on either legal page | `app/layout.tsx`, `app/(legal)/privacy-policy/page.tsx:3-7`, `app/(legal)/terms-of-service/page.tsx` | **High** |
| M3 | No `openGraph` / `twitter` metadata anywhere | `app/layout.tsx` | **High** |
| M4 | No `app/sitemap.ts`, no `app/robots.ts` | repo-wide search: 0 hits | **Critical** |
| M5 | No `opengraph-image.*` / `twitter-image.*` file convention | repo-wide search: 0 hits | **High** |
| M6 | No `keywords`, `authors`, `creator`, `publisher`, `category`, `robots` directives | `app/layout.tsx` | Medium |
| M7 | Root `title` is a plain string with **no** `title.template` — and adding one at root would double-suffix ~50 dashboard pages that already hardcode `| Optical Manager` | `app/layout.tsx:14` | **Guardrail** |
| M8 | `<html lang="en">` — no India locale signal | `app/layout.tsx:43` | Medium (GEO) |

### 2.3 Structured data

| # | Finding | Evidence | Severity |
|---|---|---|---|
| S1 | No JSON-LD anywhere in the repository | repo-wide search: 0 hits | **Critical** |

### 2.4 Content & trust signals

| # | Finding | Evidence | Severity |
|---|---|---|---|
| C1 | Hero "trusted by" strip lists 5 brands that are not customers | `HeroSection.tsx` brand strip | **High** (trust + rule 14) |
| C2 | 3 hardcoded 5-star testimonials with named people, stores and cities | `TestimonialsSection.tsx` | **High** (trust + rule 14) |
| C3 | Hardcoded stats: 30%, 100%, 24/7, 99.9% | `StatsSection.tsx` | Medium |
| C4 | Pricing (₹499/mo, ₹4,999/yr per store) is real and quotable but has no `Offer` markup | `PricingSection.tsx` | Medium |
| C5 | Footer socials: Twitter/Facebook/Instagram point at bare domains; only LinkedIn is a real company URL | `Footer.tsx:33-38` | Medium |
| C6 | All navigation is hash-anchor only (`/#features`, `/#pricing`, `/#about`, `/#contact`) — one indexable URL for the entire funnel | `Navbar.tsx`, `Footer.tsx:8-31` | **High** |

### 2.5 UI/UX & performance

| # | Finding | Evidence | Severity |
|---|---|---|---|
| U1 | 16/16 landing components are client components | `components/landing/*` | **High** |
| U2 | `FadeIn` / `StaggerContainer` start at `opacity: 0` → LCP gated on hydration | `components/landing/motion.tsx` | **High** |
| U3 | `ContinuousGridBackground` calls `setMousePos` on every `pointermove` (React state → re-render per mouse move) | `ContinuousGridBackground.tsx` | **High** (INP) |
| U4 | `TiltCard` sets 3 pieces of state per `mousemove` | `components/landing/motion.tsx` | Medium (INP) |
| U5 | No `prefers-reduced-motion` guard for any landing animation (only `components/eva/eva-animations.css` has one) | `app/globals.css` | Medium (a11y) |
| U6 | `app/(legal)/layout.tsx` wraps legal pages in the client `Navbar` + `Footer`, so legal pages ship framer-motion too | `app/(legal)/layout.tsx` | Medium |

### 2.6 Routing constraint — read before creating any route

`proxy.ts:18-31` holds a hardcoded `publicRoutes` allowlist, and `proxy.ts:246-250` redirects **any** unauthenticated request not matching it to `/login?redirect=…`. The matcher (`proxy.ts:294-298`) already excludes `sitemap.xml`, `robots.txt`, `manifest.*`, `sw.js` and static file extensions — but **not** `/llms.txt`, `/pricing`, `/about`, `/faq`, or any other new page.

> **Hard rule:** every new public route or public text file must be added to `publicRoutes` (or to the `isPublicRoute` predicate at `proxy.ts:231-244`) **in the same commit that creates it**. Otherwise it silently 307s to `/login`.

Also confirmed: `proxy.ts:252` already redirects authenticated users away from `/`, so removing the page-level `getCurrentUser()` check does not change behaviour for logged-in users.

### 2.7 Next.js 16 API constraints that shape this plan

Verified in `node_modules/next/dist/docs/`:

- **Metadata is shallowly merged.** `generate-metadata.md:1326-1328`: *"metadata with nested fields such as `openGraph` and `robots` that are defined in an earlier segment are **overwritten** by the last segment to define them."* → any page that sets `openGraph` must re-declare the whole object.
- **`title.template` applies to child segments only** and requires `title.default` (`generate-metadata.md:285-289`). A root template would re-suffix every dashboard page title → **do not add one at root**.
- **File-based metadata wins over the metadata object** (`generate-metadata.md:114`), so `app/opengraph-image.tsx` overrides any `openGraph.images`.
- **`dynamic` / `revalidate` / `fetchCache` are removed only when Cache Components is enabled** (`route-segment-config/index.md:19`). `next.config.ts` does not enable `cacheComponents`, so `export const revalidate` remains valid.
- **JSON-LD must be a native `<script type="application/ld+json">`**, not `next/script`, and `<` must be escaped to `\u003c` (`02-guides/json-ld.md:11-13, 31-36, 87`).

---

## 3. Phase roadmap

| Phase | Theme | Primary outcome | Files touched | Effort | Risk |
|---|---|---|---|---|---|
| **P1** | Technical SEO foundation | `/` prerendered, canonical + OG/Twitter, sitemap, robots | `lib/seo/site.ts` (new), `app/layout.tsx`, `app/page.tsx`, `app/sitemap.ts` (new), `app/robots.ts` (new), `app/opengraph-image.tsx` (new), `app/twitter-image.tsx` (new), `lib/seo/og-image.tsx` (new), `app/(legal)/*`, `next.config.ts` | 1–1.5 d | Low |
| **P2** | Structured data & AEO | Valid JSON-LD graph, FAQ section, `llms.txt` | `lib/seo/schema.ts` (new), `components/seo/JsonLd.tsx` (new), `components/landing/FaqSection.tsx` (new), `app/llms.txt/route.ts` (new), `proxy.ts` | 1–1.5 d | Low |
| **P3** | GEO (generative engine optimisation) | Consistent entity, India signals, citable facts | `lib/seo/site.ts`, `app/layout.tsx`, `Footer.tsx`, `Navbar.tsx`, `docs/*` | 0.5–1 d | Low |
| **P4** | UI/UX & motion budget | Server-first sections, reduced-motion, INP fixes | `components/landing/*`, `app/globals.css`, `app/page.tsx`, `app/(legal)/layout.tsx` | 2–3 d | Medium |
| **P5** | Content & dedicated pages | `/pricing`, `/about`, `/faq` indexable + anchor offsets fixed | `app/(marketing)/*` (new), `proxy.ts`, `lib/seo/site.ts`, `lib/seo/pricing.ts` (new), `Navbar.tsx`, `Footer.tsx` | 3–5 d | Medium |
| **P6** | Performance, CWV & measurement | LCP < 2.5 s, INP < 200 ms, CLS < 0.1, GSC + Bing live | `HeroVideoPlayer.tsx`, `next.config.ts`, `GoogleAnalytics.tsx`, `app/api/video/route.ts` | 1–2 d | Low |

**Dependency chain:** P1 → P2 → P3 are strictly ordered (schema needs the canonical URL constants; GEO needs the entity block). P4 is independent of P2/P3 and can run in parallel. P5 depends on P1 (sitemap + proxy allowlist). P6 must be measured after P4.

---

## 4. Phase 1 — Technical SEO foundation

**Goal:** `/` becomes a prerendered, CDN-cacheable document with a resolvable canonical URL, complete social cards, and a machine-readable sitemap/robots pair.

### 1.1 Create `lib/seo/site.ts` — single source of truth

Every other file in P1–P5 imports from here. No hardcoded URLs anywhere else.

```ts
// lib/seo/site.ts
const PRODUCTION_URL = "https://opticalmanager.in";

function resolveSiteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  // Never leak localhost into a production canonical.
  if (process.env.NODE_ENV === "development") return "http://localhost:3000";
  return PRODUCTION_URL;
}

export const SITE_URL = resolveSiteUrl();
export const SITE_NAME = "Optical Manager";
export const SITE_LOCALE = "en_IN";
export const SITE_LANGUAGE = "en-IN";

export const SITE_TITLE =
  "Optical Manager — Optical Store Billing, Inventory & Patient CRM Software";

export const SITE_DESCRIPTION =
  "Optical Manager is cloud software for optical stores and eye clinics in India — GST billing & POS, frame and lens inventory, patient prescriptions, and WhatsApp receipts in one platform.";

/** Bump when landing copy changes so sitemap <lastmod> stays truthful. */
export const CONTENT_LAST_MODIFIED = new Date("2026-12-22T00:00:00.000Z");

export const CONTACT = {
  email: "support@opticalmanager.in",
  phonePrimary: "+91-81789-62366",
  phoneSecondary: "+91-76781-06554",
  whatsappPrimary: "918178962366",
  whatsappSecondary: "917678106554",
  addressLocality: "New Delhi",
  addressRegion: "Delhi",
  addressCountry: "IN",
} as const;

/** Only real, verified profiles. Never add a placeholder handle. */
export const SOCIAL_PROFILES = [
  "https://www.linkedin.com/company/optical-manager/about/",
] as const;

export const PUBLIC_ROUTES = [
  { path: "/", changeFrequency: "weekly", priority: 1 },
  { path: "/privacy-policy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms-of-service", changeFrequency: "yearly", priority: 0.3 },
] as const;
```

> **Why `SOCIAL_PROFILES` has one entry:** `Footer.tsx:33-38` currently links Twitter/Facebook/Instagram to bare domains. Emitting those in `Organization.sameAs` would assert a false identity to Google. Add each profile only when the account is real.

### 1.2 Upgrade `app/layout.tsx` metadata

Replace the `metadata` object (`app/layout.tsx:13-35`) with the block below. **`icons`, `manifest` and `appleWebApp` are kept byte-identical** — only additive fields.

```ts
import {
  SITE_URL, SITE_NAME, SITE_TITLE, SITE_DESCRIPTION,
  SITE_LOCALE, SITE_LANGUAGE,
} from "@/lib/seo/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "optical store software",
    "optical shop billing software",
    "optical store management software India",
    "optometry clinic CRM",
    "eyewear inventory management",
    "GST billing software for optical shops",
    "patient prescription software",
  ],
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: "Business Software",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: SITE_LOCALE,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  // icons / manifest / appleWebApp: unchanged
};
```

And change `app/layout.tsx:43` from `lang="en"` to `lang={SITE_LANGUAGE}` (`en-IN`).

**Deliberate omissions (do not "fix" these):**

| Omitted | Reason |
|---|---|
| `title.template` | Would re-suffix ~50 dashboard pages that already hardcode `| Optical Manager` (M7). |
| `alternates.canonical` | Root-level canonical would be inherited by every dashboard page. Canonicals are declared per public page instead. |
| `openGraph.url` | Same inheritance problem; declared on `app/page.tsx` only. |
| `openGraph.images` / `twitter.images` | Supplied automatically by the `opengraph-image.tsx` / `twitter-image.tsx` file conventions, which outrank the metadata object. |
| `twitter.site` | No verified X/Twitter handle exists. |

### 1.3 Make `/` statically rendered — `app/page.tsx`

```diff
-import { redirect } from "next/navigation";
-import { getCurrentUser } from "@/services/auth.service";
+import type { Metadata } from "next";
+import { SITE_NAME, SITE_TITLE, SITE_DESCRIPTION, SITE_LOCALE } from "@/lib/seo/site";
 ...
-export const dynamic = "force-dynamic";
-
-export default async function HomePage() {
-  const user = await getCurrentUser();
-  if (user) {
-    if (user.role === "SUPER_ADMIN") redirect("/admin");
-    if (user.role === "SHOP_MANAGER") redirect("/shop/dashboard");
-    redirect("/owner");
-  }
+/** Prerender at build time and refresh hourly. */
+export const revalidate = 3600;
+
+export const metadata: Metadata = {
+  alternates: { canonical: "/" },
+  // `openGraph` is shallow-merged — the whole object must be re-declared here.
+  openGraph: {
+    type: "website",
+    url: "/",
+    siteName: SITE_NAME,
+    locale: SITE_LOCALE,
+    title: SITE_TITLE,
+    description: SITE_DESCRIPTION,
+  },
+  twitter: {
+    card: "summary_large_image",
+    title: SITE_TITLE,
+    description: SITE_DESCRIPTION,
+  },
+};
+
+export default function HomePage() {
```

**Behaviour parity check (why this is safe):**

| User state | Before | After |
|---|---|---|
| Unauthenticated | Landing page | Landing page (proxy allows `/`, `proxy.ts:19`) |
| Authenticated, any role | `redirect()` from `app/page.tsx:21-23` | `redirect()` from `proxy.ts:252-261` — same destinations |
| Offline-authenticated | `getCurrentUser()` resolved via offline session | `proxy.ts` sets `x-offline-session` and still redirects (`proxy.ts:287-289`) |

The only regression window is a Supabase timeout **and** no offline cookie, where a logged-in user would see the landing page instead of a redirect. The landing page exposes "Sign In", so this is not a dead end.

**Also verify** nothing in the landing tree reads request-time APIs. Audit result: `components/landing/*` contains no `cookies()`, `headers()`, `searchParams` or `noStore()` usage — `ContactSection` and `DemoRequestModal` use server actions, which do not force dynamic rendering of the page.

### 1.4 Create `app/sitemap.ts`

```ts
import type { MetadataRoute } from "next";
import { SITE_URL, PUBLIC_ROUTES, CONTENT_LAST_MODIFIED } from "@/lib/seo/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_ROUTES.map((route) => ({
    url: `${SITE_URL}${route.path === "/" ? "" : route.path}`,
    lastModified: CONTENT_LAST_MODIFIED,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
```

Notes:
- `lastModified` uses a **fixed** content date, not `new Date()` — a constantly-changing `lastmod` is a known crawl-budget anti-pattern.
- `sitemap.ts` is a cached Route Handler by default (`sitemap.md:44`) and is already excluded from the proxy matcher (`proxy.ts:296`), so **no `proxy.ts` change is needed** for `/sitemap.xml`.
- `PUBLIC_ROUTES` is the single list that P5 extends when new marketing pages ship.

### 1.5 Create `app/robots.ts`

```ts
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
```

Notes:
- `robots.txt` is already excluded from the proxy matcher (`proxy.ts:296`) → **no `proxy.ts` change needed**.
- `Disallow` prevents crawling, not indexing of already-linked URLs. Auth pages should additionally carry `robots: { index: false }` metadata — that is a P5 item (they are currently outside the landing scope).
- `host` is a Yandex directive; harmless elsewhere.

### 1.6 Create the OG/Twitter image generators

Shared builder — `lib/seo/og-image.tsx`:

```tsx
import { ImageResponse } from "next/og";
import { SITE_NAME, SITE_TITLE } from "@/lib/seo/site";

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";
export const OG_ALT =
  "Optical Manager — cloud billing, inventory and patient CRM software for optical stores";

export function renderOgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px",
          background: "linear-gradient(135deg, #0a52c3 0%, #0f172a 100%)",
          color: "#ffffff",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 16,
              background: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 34,
              fontWeight: 800,
              color: "#0a52c3",
            }}
          >
            OM
          </div>
          <div style={{ fontSize: 34, fontWeight: 700 }}>{SITE_NAME}</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 62, fontWeight: 800, lineHeight: 1.1 }}>
            Optical Store Billing, Inventory &amp; Patient CRM
          </div>
          <div style={{ fontSize: 30, color: "#c7d7f5" }}>{SITE_TITLE}</div>
        </div>

        <div style={{ fontSize: 26, color: "#93b4ec" }}>
          opticalmanager.in · Built for Indian optical retail
        </div>
      </div>
    ),
    OG_SIZE
  );
}
```

`app/opengraph-image.tsx`:

```tsx
import { OG_ALT, OG_CONTENT_TYPE, OG_SIZE, renderOgImage } from "@/lib/seo/og-image";

export const alt = OG_ALT;
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
  return renderOgImage();
}
```

`app/twitter-image.tsx` — identical body (Next requires a separate file per convention).

Notes:
- Both are **statically generated at build time** and cached (`opengraph-image.md:91`), so they add zero runtime cost.
- Placing them at `app/` root covers `/` and every child route; the legal pages inherit the same card.
- `ImageResponse` supports only flexbox + a CSS subset (`14-metadata-and-og-images.md:334`) — the markup above uses flex only, no `grid`.
- Because file-based metadata outranks the metadata object, `openGraph.images` / `twitter.images` must **not** be declared in `layout.tsx` or `page.tsx`.

### 1.7 `next.config.ts` additions

Additive only — keep `allowedDevOrigins`, `serverActions.bodySizeLimit` and the existing `headers()` block untouched:

```ts
const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: true,
  // ... existing allowedDevOrigins, serverActions, headers
};
```

`poweredByHeader: false` removes the `X-Powered-By: Next.js` fingerprint; `compress: true` is the default but makes the intent explicit for the Amplify build.

### 1.8 Legal pages — canonical + OG

`app/(legal)/privacy-policy/page.tsx:3-7` and `app/(legal)/terms-of-service/page.tsx`:

```ts
export const metadata: Metadata = {
  title: "Privacy Policy — Optical Manager",
  description: "…existing description, unchanged…",
  alternates: { canonical: "/privacy-policy" },
  openGraph: {
    type: "article",
    url: "/privacy-policy",
    siteName: SITE_NAME,
    locale: SITE_LOCALE,
    title: "Privacy Policy — Optical Manager",
    description: "…existing description, unchanged…",
  },
};
```

(Use `/terms-of-service` for the other page.) Titles keep their existing `— Optical Manager` suffix because no root template is introduced.

### Phase 1 acceptance criteria

- [x] `npx tsc --noEmit` passes with zero errors.
- [x] `npm run build` output marks `/` as **○ (Static)** with a `1h` revalidate — not `ƒ (Dynamic)`.
- [ ] `curl -s https://opticalmanager.in | grep -c 'rel="canonical"'` returns `1`, and the href is `https://opticalmanager.in`.
- [ ] `curl -s https://opticalmanager.in/sitemap.xml` returns 3 `<url>` entries with absolute `https://` locs.
- [ ] `curl -s https://opticalmanager.in/robots.txt` returns the sitemap line and the private-path disallows.
- [ ] `curl -sI https://opticalmanager.in/opengraph-image` returns `200` with `content-type: image/png`.
- [ ] `curl -sI https://opticalmanager.in` no longer returns `x-powered-by`.
- [ ] Logged-in user hitting `/` still lands on `/owner`, `/shop/dashboard` or `/admin` per role.
- [ ] Logged-out user hitting `/` still sees the landing page.
- [ ] Facebook Sharing Debugger and LinkedIn Post Inspector render the new card.
- [ ] No dashboard page title changed (spot-check `/owner`, `/shop/dashboard`, `/admin`).

### Phase 1 verification commands

```bash
npx tsc --noEmit
npm run build
# after deploy
curl -s https://opticalmanager.in | grep -E 'canonical|og:url|og:image|twitter:card'
curl -s https://opticalmanager.in/sitemap.xml
curl -s https://opticalmanager.in/robots.txt
curl -sI https://opticalmanager.in/opengraph-image
```

> **Note on this environment:** PowerShell stdout capture is unreliable here (PSReadLine crashes on long lines). Redirect command output to a temp file and read it, e.g. `npm run build *> build_tmp.txt`, then delete the temp file afterwards (AGENTS.md rule 16).

---

## 5. Phase 2 — Structured data & Answer Engine Optimisation

**Goal:** describe the business, the product, the price and the FAQ in machine-readable form so Google, Bing, ChatGPT, Perplexity and Gemini can quote Optical Manager accurately.

### 2.1 `lib/seo/faq.ts` — single source of truth for FAQ copy

The visible FAQ and the `FAQPage` JSON-LD **must** be generated from the same array. Google penalises schema whose content is not visible on the page.

```ts
// lib/seo/faq.ts
export type FaqItem = { question: string; answer: string };

export const LANDING_FAQ: FaqItem[] = [
  {
    question: "What is Optical Manager?",
    answer:
      "Optical Manager is cloud software for optical stores, eye clinics and opticians in India. It combines GST-compliant billing and POS, frame and lens inventory, patient and prescription records, and WhatsApp receipts in one platform.",
  },
  {
    question: "How much does Optical Manager cost?",
    answer:
      "Optical Manager costs ₹499 per store per month on the monthly plan, or ₹4,999 per store per year on the annual plan. Pricing is per store, so multi-store chains pay only for the stores they operate.",
  },
  {
    question: "Is Optical Manager GST compliant?",
    answer:
      "Yes. Billing supports Indian GST with multiple tax rates per invoice, so frames, lenses and services can each carry their own HSN and tax rate.",
  },
  {
    question: "Does it work without internet?",
    answer:
      "Yes. Optical Manager is an installable progressive web app with an offline session mode, so billing can continue when the connection drops and sync when it returns.",
  },
  {
    question: "Can I print barcode labels for frames?",
    answer:
      "Yes. The built-in thermal barcode engine prints 81 × 12 mm dumbbell labels natively for TSC and Zebra thermal printers.",
  },
  {
    question: "Does it store optical prescriptions?",
    answer:
      "Yes. Patient records store right and left eye prescriptions with sphere, cylinder, axis and add values in dioptres, linked to every invoice.",
  },
  {
    question: "Can I send invoices to customers on WhatsApp?",
    answer:
      "Yes. Optical Manager sends receipts through the WhatsApp Cloud API directly from the billing screen.",
  },
  {
    question: "Can I manage more than one store?",
    answer:
      "Yes. Optical Manager is multi-tenant: an owner account can operate multiple stores with separate inventory, staff and reporting under one login.",
  },
];
```

> **Truthfulness check:** every answer above is derived from capabilities already claimed on the landing page (`FeaturesShowcase`, `DeepDive`, `PricingSection`, `Footer` trust badges) and from shipped code (`lib/offline-auth`, service worker, `app/api/video`). No new claims are introduced. If any answer cannot be backed by shipped behaviour, delete the item rather than soften it.

### 2.2 `lib/seo/schema.ts` — the JSON-LD graph

```ts
import { SITE_URL, SITE_NAME, SITE_DESCRIPTION, CONTACT, SOCIAL_PROFILES } from "./site";
import type { FaqItem } from "./faq";

const ORG_ID = `${SITE_URL}/#organization`;
const SITE_ID = `${SITE_URL}/#website`;
const APP_ID = `${SITE_URL}/#software`;

function organization() {
  return {
    "@type": "Organization",
    "@id": ORG_ID,
    name: SITE_NAME,
    url: SITE_URL,
    logo: { "@type": "ImageObject", url: `${SITE_URL}/logo.svg` },
    description: SITE_DESCRIPTION,
    email: CONTACT.email,
    telephone: CONTACT.phonePrimary,
    address: {
      "@type": "PostalAddress",
      addressLocality: CONTACT.addressLocality,
      addressRegion: CONTACT.addressRegion,
      addressCountry: CONTACT.addressCountry,
    },
    areaServed: { "@type": "Country", name: "India" },
    contactPoint: [
      {
        "@type": "ContactPoint",
        telephone: CONTACT.phonePrimary,
        contactType: "sales",
        email: CONTACT.email,
        areaServed: "IN",
        availableLanguage: ["en", "hi"],
      },
    ],
    sameAs: [...SOCIAL_PROFILES],
  };
}

function website() {
  return {
    "@type": "WebSite",
    "@id": SITE_ID,
    url: SITE_URL,
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
    inLanguage: "en-IN",
    publisher: { "@id": ORG_ID },
  };
}

function softwareApplication() {
  return {
    "@type": "SoftwareApplication",
    "@id": APP_ID,
    name: SITE_NAME,
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Optical Retail Management",
    operatingSystem: "Web browser (installable PWA)",
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    inLanguage: "en-IN",
    publisher: { "@id": ORG_ID },
    featureList: [
      "GST-compliant billing and point of sale",
      "Frame and lens inventory ledger",
      "Patient records with dioptre prescriptions",
      "Thermal barcode label printing (TSC and Zebra, 81 × 12 mm)",
      "WhatsApp Cloud API receipts",
      "Multi-store, multi-tenant management",
      "Offline billing with sync",
    ],
    offers: [
      {
        "@type": "Offer",
        name: "Monthly Plan",
        price: "499",
        priceCurrency: "INR",
        availability: "https://schema.org/InStock",
        url: `${SITE_URL}/#pricing`,
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          price: "499",
          priceCurrency: "INR",
          unitCode: "MON",
          unitText: "per store per month",
        },
      },
      {
        "@type": "Offer",
        name: "Annual Plan",
        price: "4999",
        priceCurrency: "INR",
        availability: "https://schema.org/InStock",
        url: `${SITE_URL}/#pricing`,
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          price: "4999",
          priceCurrency: "INR",
          unitCode: "ANN",
          unitText: "per store per year",
        },
      },
    ],
  };
}

function faqPage(items: FaqItem[]) {
  return {
    "@type": "FAQPage",
    "@id": `${SITE_URL}/#faq`,
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
}

export function landingGraph(faq: FaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@graph": [organization(), website(), softwareApplication(), faqPage(faq)],
  };
}

export function breadcrumbGraph(crumbs: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: `${SITE_URL}${crumb.path === "/" ? "" : crumb.path}`,
    })),
  };
}
```

**Verified capability sources for `featureList` / `offers`:**

| Claim | Evidence |
|---|---|
| 81 × 12 mm D-Gum flap tag presets | `components/shop/PurchaseBulkBarcodeModal.tsx:444` |
| TSC / Zebra native printing | `components/shop/DesktopPrinterBar.tsx:167-168` (`RAW_TSPL2 (TSC / TVS)`, `RAW_ZPL2 (Zebra)`) |
| Dioptre prescriptions | `actions/prescription.actions.ts:40-42` (`rightSphere`, `rightCylinder`, `rightAxis`) |
| WhatsApp Cloud API | `app/(dashboard)/owner/promotions/waba/page.tsx:8-9` |
| Multi-tenant | `organizationId` scoping across `actions/*` |
| ₹499 / ₹4,999 per store | `components/landing/PricingSection.tsx` |

### 2.3 `components/seo/JsonLd.tsx`

```tsx
/**
 * Renders a JSON-LD block. Server component — no client bundle cost.
 * `<` is escaped so a string value can never close the script tag early.
 */
export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, "\\u003c"),
      }}
    />
  );
}
```

Mount it in `app/page.tsx` (inside `<main>`, before `<Navbar />`):

```tsx
import { JsonLd } from "@/components/seo/JsonLd";
import { landingGraph } from "@/lib/seo/schema";
import { LANDING_FAQ } from "@/lib/seo/faq";
...
<main className="...">
  <JsonLd data={landingGraph(LANDING_FAQ)} />
  ...
</main>
```

### 2.4 `components/landing/FaqSection.tsx` — visible FAQ (server component)

Native `<details>` gives an accessible accordion with **zero JavaScript**, which is both the cheapest INP win and the most crawlable markup.

```tsx
import { LANDING_FAQ } from "@/lib/seo/faq";

export default function FaqSection() {
  return (
    <section id="faq" className="relative py-16 sm:py-20">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
          Frequently asked questions
        </h2>
        <p className="mt-2 text-sm text-slate-600 sm:text-base">
          Everything optical store owners ask before switching to Optical Manager.
        </p>

        <div className="mt-8 divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {LANDING_FAQ.map((item) => (
            <details key={item.question} className="group px-4 py-3.5 sm:px-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-bold text-slate-900 sm:text-base">
                {item.question}
                <span
                  aria-hidden="true"
                  className="shrink-0 text-lg leading-none text-[#2563eb] transition-transform group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
                {item.answer}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
```

Insert `<FaqSection />` in `app/page.tsx` between `<PricingSection />` and `<ContactSection />` — FAQ after price is the highest-intent ordering.

### 2.5 What must **not** be marked up

| Tempting markup | Verdict | Reason |
|---|---|---|
| `Review` / `AggregateRating` on `TestimonialsSection` | **Forbidden** | The three 5-star testimonials are invented (`TestimonialsSection.tsx`). Self-serving `AggregateRating` without verifiable reviews violates Google's structured-data policy and AGENTS.md rule 14. |
| `Organization.aggregateRating` | **Forbidden** | Same reason. |
| `Organization.sameAs` for Twitter / Facebook / Instagram | **Forbidden** | `Footer.tsx:33-38` links bare domains, not real profiles. |
| `FAQPage` for questions not rendered on the page | **Forbidden** | Schema/content mismatch. `LANDING_FAQ` drives both. |
| `HowTo` / `Course` / `Event` | **N/A** | No such content exists. |

> **Reality check on FAQ rich results:** since August 2023 Google shows FAQ rich snippets only for a small set of authoritative government and health sites. The `FAQPage` markup is still worth shipping — Bing, ChatGPT, Perplexity and Gemini all parse it — but do not expect SERP stars from it. The real win is answer-engine citation.

### 2.6 `app/llms.txt/route.ts` — the GEO/AEO index file

```ts
import {
  SITE_URL, SITE_NAME, SITE_DESCRIPTION, CONTACT, PUBLIC_ROUTES,
} from "@/lib/seo/site";
import { LANDING_FAQ } from "@/lib/seo/faq";

export const revalidate = 86400;

export function GET() {
  const pages = PUBLIC_ROUTES.map(
    (route) => `- [${route.path === "/" ? "Home" : route.path}](${SITE_URL}${route.path === "/" ? "" : route.path})`
  ).join("\n");

  const faq = LANDING_FAQ.map(
    (item) => `### ${item.question}\n\n${item.answer}`
  ).join("\n\n");

  const body = `# ${SITE_NAME}

> ${SITE_DESCRIPTION}

## Key facts

- Product: ${SITE_NAME} — cloud software for optical stores, eye clinics and opticians.
- Market: India (GST billing, INR pricing).
- Pricing: ₹499 per store per month, or ₹4,999 per store per year.
- Platform: installable progressive web app, works offline.
- Contact: ${CONTACT.email} · ${CONTACT.phonePrimary} · ${CONTACT.addressLocality}, India.

## Pages

${pages}

## Frequently asked questions

${faq}
`;

  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=86400",
    },
  });
}
```

**Mandatory `proxy.ts` change** — `/llms.txt` is *not* in the matcher exclusion list (`proxy.ts:296` only excludes `sitemap.xml`, `robots.txt`, `manifest.*`, `sw.js` and static extensions), so without this edit the route 307s to `/login`:

```diff
 const publicRoutes = [
   "/",
+  "/llms.txt",
   "/login",
   ...
```

### Phase 2 acceptance criteria

- [x] `npx tsc --noEmit` passes.
- [ ] Rich Results Test reports **0 errors** for `Organization`, `WebSite`, `SoftwareApplication`, `FAQPage`.
- [ ] `curl -s https://opticalmanager.in/llms.txt` returns `200` with `content-type: text/plain` — **not** a 307.
- [ ] `curl -s https://opticalmanager.in | grep -c 'application/ld+json'` returns `1`.
- [ ] The FAQ section is visible on the page and every `Question.name` appears verbatim in the rendered HTML.
- [x] No `aggregateRating` or `review` key exists anywhere in the emitted JSON-LD. (Repo-wide search: the only matches are explanatory comments in `lib/seo/schema.ts` and `TrustSection.tsx`.)
- [x] `/` still renders as Static in `npm run build`.

### Phase 2 verification commands

```bash
npx tsc --noEmit
npm run build
curl -s https://opticalmanager.in/llms.txt
curl -s https://opticalmanager.in | grep -o 'application/ld+json'
# paste the page HTML into https://search.google.com/test/rich-results
```

---

## 6. Phase 3 — Generative Engine Optimisation (GEO)

**Goal:** every AI answer engine that reads the site describes Optical Manager the same way, with the same facts, the same entity name and the same geography.

### 3.1 Entity consistency — one name, everywhere

| Surface | Current | Target |
|---|---|---|
| `app/layout.tsx` title | "Optical Manager — Multi-Tenant SaaS CRM for Optical Stores" | `SITE_TITLE` from `lib/seo/site.ts` |
| `app/manifest.ts` name | "Optical Manager" | unchanged |
| `Organization.name` | — | "Optical Manager" |
| `Footer.tsx` brand | "Optical Manager" | unchanged |

Rule: the string **"Optical Manager"** must appear as a contiguous token in the `<title>`, the first `<h1>`, the `Organization.name`, the `og:site_name` and `llms.txt`. Never "OpticalManager", "Optical Manager Pro" or "OM" in machine-readable fields.

### 3.2 Citable fact block

AI engines extract short, self-contained, verifiable sentences. Add a compact fact strip to `HeroSection` (or a dedicated band under it) with these exact strings — they are already true and already appear elsewhere on the page:

- "Cloud software for optical stores in India"
- "₹499 per store per month · ₹4,999 per store per year"
- "GST-compliant billing with multi-rate invoices"
- "Works offline as an installable app"
- "Built in New Delhi, India"

Each must be a real DOM text node (not an image, not a `::before` pseudo-element) so it survives HTML extraction.

### 3.3 India / local signals

- `app/layout.tsx`: `lang="en-IN"` (already in §1.2).
- `Organization.address` → `PostalAddress` with `addressLocality: "New Delhi"`, `addressRegion: "Delhi"`, `addressCountry: "IN"` (already in §2.2).
- `Organization.areaServed` → `Country: India` (already in §2.2).
- `ContactPoint.availableLanguage` → `["en", "hi"]` (already in §2.2).
- `Footer.tsx`: render the registered address and both phone numbers as plain text, not only as `tel:` links — crawlers extract visible text more reliably than `href` values.
- `app/robots.ts`: `host` directive (already in §1.5).

> **Do not** add `LocalBusiness` schema. Optical Manager is a SaaS vendor with no walk-in storefront; a `LocalBusiness` with no physical retail location is a false signal and Google's local guidelines require a customer-facing address.

### 3.4 Fix the placeholder social links — `Footer.tsx:33-38`

Current: Twitter, Facebook and Instagram point at bare domains (`https://twitter.com`, `https://facebook.com`, `https://instagram.com`). Two options, pick one:

1. **Preferred** — remove the three placeholder icons, keep LinkedIn (the only real profile), and add `SOCIAL_PROFILES` from `lib/seo/site.ts` as the single source for both the footer and `Organization.sameAs`.
2. Keep the icons but point them at the real profiles once created, then add those URLs to `SOCIAL_PROFILES`.

Leaving bare-domain links live is a trust negative for both users and crawlers.

### 3.5 Off-site entity reinforcement (manual, not code)

| Action | Why |
|---|---|
| Claim / verify Google Business Profile for "Optical Manager", New Delhi | Feeds the Knowledge Panel and local AI answers. |
| Verify the site in Bing Webmaster Tools and submit `sitemap.xml` | Bing powers ChatGPT search. |
| Submit to IndexNow (`api.indexnow.org`) on deploy | Fast indexing for Bing/Yandex. |
| Keep the LinkedIn company page name exactly "Optical Manager" | `sameAs` consistency. |
| Publish the same ₹499 / ₹4,999 pricing on any directory listing | Price consistency across the corpus. |

### Phase 3 acceptance criteria

- [x] `grep -ri "OpticalManager" app/ components/ lib/` returns no machine-readable occurrences. (Remaining hits are internal JS identifiers only — `OpticalManagerOfflineDB`, `OpticalManagerDB`, `__opticalManagerDashboardPortionCache` — none on an SEO surface. `lib/seo/` uses the lowercase domain `opticalmanager.in` and the spaced brand `Optical Manager`.)
- [ ] The fact strip renders as selectable text in the DOM.
- [x] No bare-domain social links remain in `Footer.tsx`.
- [x] `Organization.sameAs` and the footer social list are generated from the same `SOCIAL_PROFILES` constant.
- [x] No `LocalBusiness` type exists in any JSON-LD.

---

## 7. Phase 4 — UI/UX, motion budget & Core Web Vitals

**Goal:** the landing page paints its content before JavaScript arrives, honours `prefers-reduced-motion`, and stops re-rendering React on every mouse move.

### 4.1 Global reduced-motion guard — `app/globals.css`

Append at the end of the file (the only existing reduced-motion rule lives in `components/eva/eva-animations.css` and does not cover the landing page):

```css
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

### 4.2 Un-gate the LCP element — `components/landing/HeroSection.tsx`

The `<h1>` at `HeroSection.tsx:38-49` is the LCP element and currently renders with inline `opacity: 0` in the SSR HTML (`initial={{ opacity: 0, y: 16 }}`). The browser cannot paint it until the framer-motion bundle downloads and hydrates.

**Rule: above-the-fold entrance animations must not animate `opacity`.** Animate `y` only — the text is painted at full opacity on the first frame and still slides in.

```diff
-            <motion.h1
-              initial={{ opacity: 0, y: 16 }}
-              animate={{ opacity: 1, y: 0 }}
-              transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
+            <motion.h1
+              initial={{ y: 16 }}
+              animate={{ y: 0 }}
+              transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
```

Apply the same change to the subtitle (`:52-59`), the CTA row (`:62-67`) and the video column (`:123-128`, drop `opacity: 0` and `scale: 0.97`, keep `y`). The micro-pill (`:25-35`) may keep its opacity animation — it is not an LCP candidate.

### 4.3 `components/landing/motion.tsx` — three targeted fixes

**(a) `FadeIn` must respect reduced motion.** Add the import and an early return *after* the hooks:

```tsx
import { motion, useReducedMotion, ... } from "framer-motion";

export function FadeIn({ /* props unchanged */ }) {
  const prefersReduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const isInView = useInView(ref, { once, margin: "-60px" });

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }
  // ...existing motion.div
}
```

**(b) `TiltCard` must stop re-rendering React on `mousemove`.** Replace the three `useState` hooks (`:140-142`) with CSS custom properties written through a ref — zero React renders:

```tsx
export function TiltCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el || prefersReduced) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    el.style.setProperty("--tilt-x", `${((y - rect.height / 2) / (rect.height / 2)) * -5}deg`);
    el.style.setProperty("--tilt-y", `${((x - rect.width / 2) / (rect.width / 2)) * 5}deg`);
    el.style.setProperty("--glow-x", `${(x / rect.width) * 100}%`);
    el.style.setProperty("--glow-y", `${(y / rect.height) * 100}%`);
    el.style.setProperty("--glow-o", "1");
  };

  const handleMouseLeave = () => {
    const el = cardRef.current;
    if (!el) return;
    el.style.setProperty("--tilt-x", "0deg");
    el.style.setProperty("--tilt-y", "0deg");
    el.style.setProperty("--glow-o", "0");
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{ transformStyle: "preserve-3d" }}
      className={`relative group [transform:perspective(1000px)_rotateX(var(--tilt-x,0deg))_rotateY(var(--tilt-y,0deg))] transition-transform duration-200 ease-out ${className}`}
    >
      <div
        className="pointer-events-none absolute -inset-px rounded-[inherit] transition-opacity duration-300 z-10"
        style={{
          opacity: "var(--glow-o, 0)",
          background:
            "radial-gradient(400px circle at var(--glow-x,50%) var(--glow-y,50%), rgba(37,99,235,0.08), transparent 70%)",
        }}
      />
      {children}
    </div>
  );
}
```

> `TiltCard` no longer needs `motion.div`, so `framer-motion` drops out of that path entirely. Verify the `perspective` value visually — the original relied on framer's default `perspective: 1000px`.

**(c) `AnimatedCounter` must render the real number in SSR HTML.** Today `displayValue` starts at `0`, so the raw HTML of the stats section reads "0+" instead of the real figure — bad for crawlers and for users on slow connections. Drive the DOM node directly instead of React state:

```tsx
export function AnimatedCounter({ value, prefix = "", suffix = "", decimals = 0, duration = 1.6 }: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  const isInView = useInView(ref, { once: true, margin: "-40px" });
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el || !isInView || prefersReduced) return;
    let raf = 0;
    let start: number | null = null;
    const step = (t: number) => {
      if (start === null) start = t;
      const p = Math.min((t - start) / (duration * 1000), 1);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = `${prefix}${(eased * value).toFixed(decimals)}${suffix}`;
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [isInView, value, duration, prefix, suffix, decimals, prefersReduced]);

  return (
    <span ref={ref} className="tabular-nums">
      {prefix}{value.toFixed(decimals)}{suffix}
    </span>
  );
}
```

Result: SSR HTML contains the final figure, and the count-up costs **zero** React renders instead of ~96 per counter.

### 4.4 `components/landing/ContinuousGridBackground.tsx` — kill the per-pointermove re-render

`setMousePos` on every `pointermove` (`:31`) re-renders the component on each mouse event, and the `useEffect` dependency on `isHovering` (`:46`) tears down and re-binds both listeners every time the hover flag flips. Replace state with refs + CSS variables, throttled to one write per animation frame:

```tsx
"use client";

import { useEffect, useRef } from "react";
import { motion, useScroll, useSpring, useTransform, useReducedMotion } from "framer-motion";

export default function ContinuousGridBackground() {
  const spotlightRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();

  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 80, damping: 25, restDelta: 0.001,
  });
  const beamY = useTransform(smoothProgress, [0, 1], ["5%", "92%"]);

  useEffect(() => {
    if (prefersReduced) return;
    const el = spotlightRef.current;
    if (!el) return;

    let raf = 0;
    let pending: { x: number; y: number } | null = null;

    const flush = () => {
      raf = 0;
      if (!pending) return;
      el.style.setProperty("--mx", `${pending.x}px`);
      el.style.setProperty("--my", `${pending.y}px`);
      el.style.setProperty("--mo", "1");
      pending = null;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      pending = { x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(flush);
    };

    const onPointerLeave = () => el.style.setProperty("--mo", "0");

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("mouseleave", onPointerLeave);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("mouseleave", onPointerLeave);
    };
  }, [prefersReduced]);

  return (
    <div aria-hidden="true" className="absolute inset-0 pointer-events-none overflow-hidden z-0">
      {/* Precision 56px (3.5rem) Continuous Industrial Grid Canvas */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#e2e8f0_1px,transparent_1px),linear-gradient(to_bottom,#e2e8f0_1px,transparent_1px)] bg-[size:3.5rem_3.5rem] opacity-45" />

      {/* Dynamic Cursor Spotlight — CSS vars, zero React state */}
      <div
        ref={spotlightRef}
        className="fixed inset-0 pointer-events-none transition-opacity duration-500 z-0"
        style={{
          opacity: "var(--mo, 0)",
          background:
            "radial-gradient(550px circle at var(--mx,-1000px) var(--my,-1000px), rgba(37,99,235,0.07), transparent 70%)",
        }}
      />

      {/* Scroll-Driven Atmospheric Traveling Light Beam */}
      <motion.div
        className="absolute left-1/2 -translate-x-1/2 w-[46rem] h-[32rem] rounded-full blur-3xl pointer-events-none opacity-40 bg-gradient-to-r from-blue-400/20 via-cyan-400/25 to-indigo-400/20"
        style={{ top: beamY }}
      />

      {/* Atmospheric Section Accent Washes — keep the 6 existing wash divs verbatim */}
    </div>
  );
}
```

Net effect: **0 React renders per mouse move** (was 1 per move), listeners bound once, and the spotlight is disabled entirely for reduced-motion users.

### 4.5 `components/landing/HeroVideoPlayer.tsx` — stop double-fetching the hero video

Two defects at `:146-164`:

1. `preload="auto"` forces the full video download before the page is interactive, competing with the LCP text and the poster.
2. The second `<source src="/api/video">` streams **the same file** (`app/api/video/route.ts:6` → `public/videos/hero-intro.mp4`). It is a redundant fallback that can only ever fire if the first source fails — and it costs a Node route invocation when it does.

```diff
           <video
             ref={videoRef}
             poster="/videos/hero-poster.jpg"
             playsInline
             autoPlay
             loop
             muted
-            preload="auto"
+            preload="metadata"
             onPlay={() => setIsPlaying(true)}
             onPause={() => setIsPlaying(false)}
             onPlaying={() => setIsPlaying(true)}
             onTimeUpdate={handleTimeUpdate}
             onLoadedMetadata={handleLoadedMetadata}
             onClick={handleVideoClick}
             className="w-full h-full object-cover cursor-pointer block"
           >
             <source src="/videos/hero-intro.mp4" type="video/mp4" />
-            <source src="/api/video" type="video/mp4" />
           </video>
```

Then gate autoplay so mobile and data-saver users get the poster instead of a multi-megabyte download — replace the mount effect at `:21-36`:

```tsx
useEffect(() => {
  const video = videoRef.current;
  if (!video) return;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const saveData = (navigator as any).connection?.saveData === true;
  const desktop = window.matchMedia("(min-width: 1024px)").matches;

  if (reduced || saveData || !desktop) {
    setIsPlaying(false);
    return;
  }

  video.muted = true;
  video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
}, []);
```

The existing center play overlay (`:189-208`) already renders whenever `isPlaying` is false, so no new UI is needed.

**Dead code to delete in the same commit (AGENTS.md rule 12):**

| Path | Why |
|---|---|
| `app/api/video/route.ts` | Its only consumer was the removed `<source>`. |
| `proxy.ts:235` (`pathname.startsWith("/api/video")`) | Allowlist entry for the deleted route. |
| `public/landing/hero-intro.mp4` | Unreferenced duplicate of `public/videos/hero-intro.mp4`. |

> `proxy.ts:236-237` (`/videos/`, `/landing/`) are already dead — the matcher at `:296` excludes `*.mp4` and `*.jpg`, so those requests never reach the proxy. Leave them or remove them; removing is cleaner. **Do not** remove `/book/`, `/share/` or `/icons/` — those are live.

### 4.6 Server-first sections — drop `"use client"` where it is not needed

Verified by scanning every file in `components/landing/` for hooks and `motion.*` usage:

| Component | Hooks | `motion.*` usage | Verdict |
|---|---|---|---|
| `DeepDive.tsx` | none | **import only, never used** | → **server** (delete the dead `motion` import) |
| `FeaturesShowcase.tsx` | none | `motion.div` ×2 (`:64`, `:111`) | → **server** after extracting `StaggerItem` |
| `StatsSection.tsx` | none | `motion.div` ×2 (`:73`, `:99`) | → **server** after extracting `StaggerItem` |
| `TestimonialsSection.tsx` | none | `motion.div` ×2 (`:69`, `:117`) | → **server** after extracting `StaggerItem` |
| `Footer.tsx` | none | `motion.a` (`:135`) + `onClick={scrollToTop}` (`:224`) | stays **client** |
| `Navbar`, `HeroSection`, `HeroVideoPlayer`, `PricingSection`, `ContactSection`, `DemoRequestModal`, `InstallAppButton`, `StandaloneRedirect`, `ContinuousGridBackground`, `HeroCardBackdrop`, `motion` | yes | yes | stay **client** |

**Step 1 — add `StaggerItem` to `components/landing/motion.tsx`:**

```tsx
export function StaggerItem({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <motion.div variants={staggerItem} className={className}>
      {children}
    </motion.div>
  );
}
```

**Step 2 — in each of the three sections:**

```diff
-"use client";
-
 import { FadeIn, StaggerContainer, staggerItem, TiltCard } from "./motion";
-import { motion } from "framer-motion";
+import { StaggerItem } from "./motion";
...
-            <motion.div key={feature.title} variants={staggerItem}>
+            <StaggerItem key={feature.title}>
...
-            </motion.div>
+            </StaggerItem>
```

**Step 3 — `DeepDive.tsx`:** delete `"use client"` and the unused `import { motion } from "framer-motion";` (line 6). `FadeIn` and `TiltCard` are client components and remain valid children of a server component.

**Expected effect:** the `FEATURES`, `stats` and `TESTIMONIALS` arrays stop being serialised into the client bundle, and four section trees render on the server. `framer-motion` still ships because `FadeIn`/`StaggerContainer`/`StaggerItem` are client — this is a bundle-size trim, not an elimination.

**Optional follow-up (defer unless bundle budget demands it):** extract the `scrollToTop` button from `Footer.tsx:224` into a tiny client component so `Footer` can also become a server component.

### 4.7 `app/(legal)/layout.tsx` — stop shipping framer-motion to legal pages

The legal layout wraps `privacy-policy` and `terms-of-service` in the client `Navbar` and `Footer`. Legal pages are static text and should not download the animation runtime.

Replace the client chrome with a minimal server-rendered header (brand link back to `/` + a "Sign In" link) and a plain-text footer. Keep the existing `max-w-3xl` prose container. This removes `framer-motion` from both legal routes entirely.

### Phase 4 acceptance criteria

- [x] `npx tsc --noEmit` passes.
- [ ] `npm run build` first-load JS for `/` is **lower** than the pre-change baseline (record both numbers).
- [ ] View-source of `/` shows the `<h1>` **without** `opacity:0` in its inline style.
- [ ] View-source of `/` shows the real stat figures, not `0`.
- [ ] Chrome DevTools → Rendering → "Emulate `prefers-reduced-motion: reduce`": no entrance animations play, the hero video does not autoplay, and the cursor spotlight is inert.
- [ ] Performance panel: moving the mouse across the page produces **no** React commit (React DevTools Profiler shows 0 renders).
- [ ] Lighthouse mobile: LCP < 2.5 s, CLS < 0.1, TBT < 200 ms.
- [ ] `app/api/video/route.ts` and `public/landing/hero-intro.mp4` no longer exist; `grep -r "api/video" .` returns nothing. **Deliberately not met** — see §11.2: the assets were retained per the "fix, don't remove" instruction, and the redundant second `<source src="/api/video">` was removed from `HeroVideoPlayer.tsx` instead. The only remaining `api/video` references are the `proxy.ts` allowlist entry and explanatory comments.
- [ ] The hero video still plays on desktop and shows the poster on mobile.


---

## 8. Phase 5 — Content depth & dedicated indexable pages

**Why:** the entire marketing surface is one URL (`/`) with four hash anchors. Google indexes one document, so the page can only rank for one intent cluster, and there is no URL to link to for "optical shop billing software price in India" or "optical POS FAQ". Hash fragments (`/#pricing`) are **not** separate URLs and never rank independently.

**Verified anchor state:** all four navbar targets exist — `#features` (`FeaturesShowcase.tsx:38`), `#about` (`DeepDive.tsx:11`), `#pricing` (`PricingSection.tsx:35`), `#contact` (`ContactSection.tsx:31`) — plus `#stats` (`StatsSection.tsx:47`) used by the footer. No broken anchors.

### 5.1 Fix anchor scroll offset (do this first — it is a 5-line change)

`app/globals.css:53` sets `html { scroll-behavior: smooth }` and `app/layout.tsx:43` sets `data-scroll-behavior="smooth"`, but **no element in the codebase has `scroll-mt-*`** (verified: zero matches). Every `/#features` jump therefore parks the section heading underneath the sticky navbar.

Add `scroll-mt-24` (96 px ≈ navbar height + breathing room) to each anchor target:

```diff
-    <section id="features" className="relative py-20 lg:py-28 ...
+    <section id="features" className="relative scroll-mt-24 py-20 lg:py-28 ...
```

Apply to `FeaturesShowcase.tsx:38`, `DeepDive.tsx:11`, `PricingSection.tsx:35`, `ContactSection.tsx:31`, `StatsSection.tsx:47`, and the new `FaqSection` (`id="faq"`).

### 5.2 New route `/pricing`

**Intent:** "optical shop software price", "billing software for optical store cost India". Highest commercial-intent query in this niche and currently un-rankable.

**File:** `app/(marketing)/pricing/page.tsx` — a new route group `(marketing)` so the landing page, `/pricing`, `/about` and `/faq` share one server-rendered chrome without touching `app/(legal)/layout.tsx`.

**Structure (server component, no `"use client"`):**

1. `<h1>` — "Optical Manager Pricing — ₹499/month per store" (one `<h1>`, keyword + price).
2. Plan comparison table — two columns, **Monthly ₹499** and **Annual ₹4,999**, sourced from the same constants the landing `PricingSection` uses. Extract those numbers into `lib/seo/pricing.ts` as the single source of truth and import from both places so the two pages can never drift.
3. Feature matrix (server-rendered `<table>` with `<th scope="col">` / `<th scope="row">`) — GST invoicing, thermal 81×12 mm barcode labels, Rx dioptre tracking, multi-store, WhatsApp receipts, offline mode.
4. "What is included / not included" lists.
5. 4–6 pricing-specific FAQs (subset of `lib/seo/faq.ts`, filtered by a `category: "pricing"` field) rendered with the same `FaqSection` markup.
6. CTA to `/signup` and to the demo form.

**Metadata:**

```ts
export const metadata: Metadata = {
  title: "Pricing — Optical Shop Billing Software at ₹499/month",
  description:
    "Optical Manager pricing: ₹499 per store per month or ₹4,999 per year. Includes GST billing, thermal barcode labels, prescription tracking, multi-store and WhatsApp receipts.",
  alternates: { canonical: "/pricing" },
};
```

**Do not** declare `openGraph.images` or `twitter.images` — the root `app/opengraph-image.tsx` file convention overrides the metadata object (verified in the Next.js 16 docs). Add `app/(marketing)/pricing/opengraph-image.tsx` only if a bespoke card is wanted.

**Schema:** `Product` + `Offer` (`price: "499"`, `priceCurrency: "INR"`, `availability: "https://schema.org/InStock"`) plus `BreadcrumbList`. Reuse the `JsonLd` component from Phase 2.

### 5.3 New route `/faq`

**Intent:** long-tail question queries and AEO/GEO citation surface.

**File:** `app/(marketing)/faq/page.tsx` — server component that renders **all** entries from `lib/seo/faq.ts` grouped by category, each group as an `<h2>` with `<h3>` questions. Emits `FAQPage` JSON-LD for the full set.

**Critical:** the landing page's `FaqSection` must render a **subset** (the 6 highest-value questions) while `/faq` renders the complete set. Emitting the same `FAQPage` payload on two URLs is duplicate structured data; give the landing page its own subset and keep `/faq` canonical for the long tail. Both pages carry `alternates.canonical` pointing at themselves.

**Metadata:**

```ts
export const metadata: Metadata = {
  title: "Optical Manager FAQ — Billing, Barcodes, GST & Offline Mode",
  description:
    "Answers to common questions about Optical Manager: GST invoicing, thermal barcode label printing, prescription tracking, offline mode, multi-store setup and pricing.",
  alternates: { canonical: "/faq" },
};
```

### 5.4 New route `/about`

**Intent:** brand/entity queries ("Optical Manager software", "who makes Optical Manager") and E-E-A-T signals. Currently the "About" nav item points at `/#about`, which is the `DeepDive` product-tour section — not an about page.

**File:** `app/(marketing)/about/page.tsx` — server component. Content must be **factual only** (AGENTS.md rule 14): what the product does, who it is for (independent optical retailers and multi-store chains in India), the technology and hosting posture, the support channel (`CONTACT` from `lib/seo/site.ts`), and the company's LinkedIn page (the only real social profile — `Footer.tsx:37`).

**Explicitly forbidden on this page:** founding-year claims, team-size claims, customer counts, awards, or any statistic not backed by a live database query. The `StatsSection` figures are marketing copy and must not be restated as corporate facts.

**Schema:** `AboutPage` + `Organization` (the `Organization` node already emitted site-wide from Phase 2 — reference it by `@id` rather than duplicating it).

### 5.5 Wire the new routes in (mandatory, same commit)

Every new public route 307-redirects to `/login` unless it is added to the hardcoded allowlist. Two files, two entries per route:

**1. `proxy.ts:18-31` — add to `publicRoutes`:**

```diff
   "/privacy-policy", 
   "/terms-of-service",
+  "/pricing",
+  "/faq",
+  "/about",
   "/sw.js",
```

**2. `lib/seo/site.ts` — add to `PUBLIC_ROUTES`** (this single list feeds `app/sitemap.ts` and `app/llms.txt/route.ts`):

```diff
 export const PUBLIC_ROUTES = [
   { path: "/", changeFrequency: "weekly", priority: 1 },
+  { path: "/pricing", changeFrequency: "monthly", priority: 0.9 },
+  { path: "/faq", changeFrequency: "monthly", priority: 0.7 },
+  { path: "/about", changeFrequency: "yearly", priority: 0.5 },
   { path: "/privacy-policy", changeFrequency: "yearly", priority: 0.3 },
```

**3. Re-point the navigation** so the new URLs are actually discoverable (orphan pages do not rank):

- `Navbar.tsx:13-18` — change `Pricing` to `/pricing` and `About` to `/about`; keep `Features` and `Contact` as hash anchors on `/` (they are genuinely on-page sections). Add `FAQ` → `/faq`.
- `Footer.tsx:8-31` — repoint `Pricing Plans` → `/pricing`, `About Optical Manager` → `/about`, and add `FAQ` → `/faq` under `companyLinks`. Leave the `/#features` and `/#about` product deep-links as-is; they are legitimate in-page jumps.
- Because `Navbar` is a client component using `next/link`, these become client-side transitions with no full reload.

### Phase 5 acceptance criteria

- [ ] `curl -I https://<preview>/pricing`, `/faq`, `/about` each return **200**, not a 307 to `/login`.
- [ ] Each new page has exactly one `<h1>`, a self-referencing `<link rel="canonical">`, and a unique `<title>` / `<meta name="description">`.
- [x] `/sitemap.xml` lists all four marketing URLs with the correct priorities. (`PUBLIC_ROUTES` in `lib/seo/site.ts` — `/` 1.0, `/pricing` 0.9, `/faq` 0.7, `/about` 0.5, plus the two legal pages at 0.3.)
- [x] `/llms.txt` lists the new pages (it derives from `PUBLIC_ROUTES`).
- [ ] `/#features`, `/#pricing`, `/#about`, `/#contact`, `/#stats` all land with the heading fully visible below the sticky navbar.
- [ ] Rich Results Test: `/pricing` shows `Product` + `Offer` + `BreadcrumbList`; `/faq` shows `FAQPage`; `/about` shows `AboutPage`.
- [x] No `FAQPage` question appears in the JSON-LD of **both** `/` and `/faq` (subset vs. full set). (`LANDING_FAQ` 6 items on `/`, `FAQ_PAGE_ONLY` 6 items on `/faq`, both sliced from `ALL_FAQ`.)
- [x] No invented statistics, reviews, or company facts on `/about` or `/pricing`. (`/about` carries an explicit "factual only" comment listing founding year, team size, customer counts and awards as deliberately omitted.)
- [x] `npx tsc --noEmit` and `npm run build` pass.


---

## 9. Phase 6 — Performance, Core Web Vitals & measurement

**Why:** everything above is worthless if the page is slow or if nobody can see whether it worked. Phase 4 fixes the mechanics; Phase 6 locks in a budget and instruments it.

### 6.1 Performance budget

Record the baseline **before** Phase 4 so the delta is provable:

```bash
npm run build 2>&1 | Select-String -Pattern "First Load JS|Route \(app\)"
```

Targets for `/` (mobile, Lighthouse, throttled):

| Metric | Target |
|---|---|
| LCP | < 2.5 s |
| CLS | < 0.1 |
| INP | < 200 ms |
| TBT | < 200 ms |
| First Load JS (route `/`) | ≤ 180 kB gzipped |
| Above-the-fold image payload | ≤ 250 kB |

If First Load JS exceeds budget after Phase 4, the next lever is the optional `Footer` server conversion noted in §4.6, followed by lazy-loading `DemoRequestModal` via `next/dynamic` (it is only needed after a click).

### 6.2 Image audit

- Every `<Image>` in `components/landing/` must have explicit `width`/`height` (or `fill` inside a sized parent) to prevent CLS.
- The hero visual must carry `priority` (or `fetchPriority="high"`); everything below the fold must **not**.
- Confirm `next.config.ts` image formats include AVIF/WebP and that remote patterns are restricted to the actual asset hosts.

### 6.3 Measurement

- **Google Search Console** — verify `opticalmanager.in`, submit `/sitemap.xml`, and after 4 weeks report: indexed page count, impressions/clicks per query cluster, and whether `/pricing` and `/faq` are indexed.
- **Bing Webmaster Tools** — import from GSC (Bing also powers ChatGPT search, so this matters for GEO).
- **Core Web Vitals** — GSC → Experience → Core Web Vitals, plus the `web-vitals` field data available through `components/analytics/GoogleAnalytics.tsx` if it is wired to GA4.
- **Structured data** — monthly Rich Results Test pass on `/`, `/pricing`, `/faq`, `/about`; watch GSC → Enhancements for `FAQ` / `Product` / `Organization` errors.
- **AEO/GEO spot check** — once a month, query an LLM assistant with "best billing software for optical shop in India" and record whether `opticalmanager.in` is cited. This is the only practical proxy for generative-engine visibility.

### Phase 6 acceptance criteria

- [ ] Baseline and post-Phase-4 First Load JS numbers are both recorded in this document.
- [ ] Lighthouse mobile on `/` meets every target in the §6.1 table.
- [x] No `<Image>` in `components/landing/` lacks dimensions. (`DeepDive` 680×440, `FeaturesShowcase` 400×240, `Footer` 36×36, `Navbar` 32×32 + 28×28 — all explicit; the navbar logo carries `priority`, everything below the fold does not.)
- [ ] GSC property verified and sitemap submitted.
- [ ] Bing Webmaster Tools property verified.

---

## 10. Sequencing summary

| Phase | Scope | Risk | Depends on |
|---|---|---|---|
| 1 | `lib/seo/site.ts`, `sitemap.ts`, `robots.ts`, root metadata, canonical, `manifest.ts` | Low | — |
| 2 | `lib/seo/faq.ts`, `lib/seo/schema.ts`, `JsonLd`, `FaqSection`, `/llms.txt` + proxy allowlist | Medium (proxy edit) | 1 |
| 3 | Heading hierarchy, semantic landmarks, alt text, link text, `aria-*` | Low | — |
| 4 | Reduced motion, LCP un-gate, `motion.tsx` perf, server-first sections, dead-code deletion | Medium | — |
| 5 | `/pricing`, `/faq`, `/about`, anchor offsets, nav rewiring, proxy + sitemap entries | Medium (proxy edit) | 1, 2 |
| 6 | Budget, image audit, GSC/Bing measurement | Low | 4 |

**Recommended order of execution:** 1 → 2 → 3 → 4 → 5 → 6. Phases 3 and 4 are independent of 1 and 2 and can be done in parallel if two workstreams are available.

**Every phase must, in the same commit:** update the affected files in `docs/` (`overview.md`, `architecture.md`, `api_routes.md` for `/llms.txt`, `database_schema.md` if any table changes — none do here) per AGENTS.md rule 10, and delete any temporary scan/audit files per rule 16.

---

## 11. Implementation delta (what actually shipped)

Phases 1–5 are implemented. This section records every place where the shipped code **deliberately differs** from the plan above, so the document stays truthful.

### 11.1 Truthfulness replacements (AGENTS.md rule 14)

The plan flagged the invented testimonials and brand strip as a business decision. The decision taken was to **fix the content, not delete the section** — every section keeps its visual weight and layout, but the claims are now verifiable.

| Surface | Before | After |
|---|---|---|
| `components/landing/TestimonialsSection.tsx` | 3 invented 5-star reviews (fake names, stores, cities) | **Deleted.** Replaced by `components/landing/TrustSection.tsx` — GST compliance, multi-tenant data isolation, support hours. All three are verifiable against the Terms of Service and shipped code. |
| `HeroSection` brand marquee | 5 invented brand names under "Trusted by leading optical retailers across India" | Replaced by the §3.2 **citable fact strip** (5 real DOM text nodes). |
| `StatsSection` | "30% faster billing", "100% stock accuracy", "24/7", "99.9% uptime" | Verifiable figures only: ₹499 / month, 14-day trial, 81 × 12 mm D-Gum label, 0 internet needed to bill. |
| `Footer` status pill | `Cloud Sync Active • 99.9% Uptime` | `Cloud Sync Active • Offline-Ready PWA` |
| `PricingSection` annual perks | "Priority 24/7 dedicated phone & WhatsApp support" | "Priority phone & WhatsApp support (Mon–Sat, 9 AM – 7 PM IST)" — the 24/7 claim contradicted the published Terms of Service support hours. |

No `Review`, `AggregateRating` or `LocalBusiness` markup exists anywhere in the emitted JSON-LD.

### 11.2 Assets retained rather than deleted

§4.5 called for deleting `app/api/video/route.ts`, `public/landing/hero-intro.mp4` and the `proxy.ts` `/api/video` allowlist entry. Per the instruction that assets must be **fixed, not removed**, they were kept:

- The redundant second `<source src="/api/video">` **was** removed from `HeroVideoPlayer.tsx`, so the double fetch and the extra Node route invocation are gone.
- `app/api/video/route.ts` and `public/landing/hero-intro.mp4` still exist but are no longer referenced by the player.
- `proxy.ts` still carries the `/api/video`, `/videos/` and `/landing/` allowlist entries.

If a future cleanup pass wants them gone, deleting all four together is safe — nothing references them.

### 11.3 FAQ split

`lib/seo/faq.ts` now holds 12 categorised entries:

- `LANDING_FAQ` — the 6 highest-intent questions (`onLanding: true`), rendered by `FaqSection` and marked up in the landing page's `FAQPage`.
- `FAQ_PAGE_ONLY` — the other 6, marked up in `/faq`'s `FAQPage`.

`/faq` **renders** all 12 grouped by category but only **marks up** the 6 it owns, so the same `FAQPage` payload is never emitted on two URLs.

### 11.4 Files added

| Path | Purpose |
|---|---|
| `lib/seo/site.ts` | Site constants, `PUBLIC_ROUTES`, `absoluteUrl()` |
| `lib/seo/faq.ts` | Categorised FAQ source of truth |
| `lib/seo/schema.ts` | JSON-LD graph builders |
| `lib/seo/og-image.tsx` | Shared 1200×630 card renderer |
| `lib/seo/pricing.ts` | `PRICING` + `PRICING_MATRIX` |
| `components/seo/JsonLd.tsx` | Native `<script type="application/ld+json">` renderer |
| `components/landing/FaqSection.tsx` | Visible FAQ accordion (server, zero JS) |
| `components/landing/TrustSection.tsx` | Replaces `TestimonialsSection` |
| `app/sitemap.ts`, `app/robots.ts` | Metadata routes |
| `app/opengraph-image.tsx`, `app/twitter-image.tsx` | File-convention social cards |
| `app/llms.txt/route.ts` | GEO/AEO index |
| `app/(marketing)/layout.tsx` | Server-rendered chrome for marketing pages |
| `app/(marketing)/pricing/page.tsx` | `/pricing` |
| `app/(marketing)/faq/page.tsx` | `/faq` |
| `app/(marketing)/about/page.tsx` | `/about` |

### 11.5 Files deleted

| Path | Reason |
|---|---|
| `components/landing/TestimonialsSection.tsx` | Replaced by `TrustSection.tsx` (see §11.1). |

### 11.6 Still open (Phase 6)

- Record the baseline and post-change First Load JS numbers for `/`. **Note:** Next.js 16.2.4 no longer prints a `Size` / `First Load JS` column — the build table is `Route (app) | Revalidate | Expire` only. The §6.1 `npm run build | Select-String "First Load JS"` command therefore returns nothing on this version; read the figure from Lighthouse's "Reduce unused JavaScript" / "JavaScript execution time" audits or from the `.next/static/chunks` payload instead.
- Verify the GSC and Bing Webmaster Tools properties and submit `/sitemap.xml`.
- Run Lighthouse mobile on `/` against the §6.1 budget.
- `next.config.ts` still has no `images` block. Next.js 16 defaults to `image/webp` and blocks all remote hosts when `remotePatterns` is absent, so the §6.2 requirement is satisfied by default — adding `formats: ["image/avif", "image/webp"]` is an optional further win, deliberately not applied here because it changes the encoding of every dashboard image.
- Off-site entity reinforcement (§3.5) is manual and not code.

### 11.7 Build verification (2026-12-22)

`npx tsc --noEmit` → exit 0. `npm run build` → exit 0, Turbopack compile 100 s, TypeScript 2.8 min, **21/21 static pages** generated, `.next/BUILD_ID` written.

Every public marketing route is prerendered as static content:

| Route | Type |
|---|---|
| `/` | `○ Static` (revalidate 1h) |
| `/about`, `/faq`, `/pricing` | `○ Static` |
| `/llms.txt` | `○ Static` (revalidate 1d) |
| `/robots.txt`, `/sitemap.xml` | `○ Static` |
| `/opengraph-image`, `/twitter-image` | `○ Static` |
| `/manifest.webmanifest` | `○ Static` |
| `/privacy-policy`, `/terms-of-service` | `○ Static` |
| `/offline`, `/login`, `/signup`, `/forgot-password`, `/reset-password` | `○ Static` |
| `/book/[slug]`, `/share/*`, `/shop/*`, `/owner/*`, `/admin/*` | `ƒ Dynamic` (unchanged) |

### 11.8 Acceptance-criteria status

**Implementation is complete.** Every code change in Phases 1–6 is in the working tree, type-checks clean and builds green. The checkboxes above are split into two groups:

**Ticked (verified locally, 2026-12-22):** all `npx tsc --noEmit` / `npm run build` criteria, `/` prerendering as Static with a `1h` revalidate, the absence of `aggregateRating` / `review` / `LocalBusiness` in emitted JSON-LD, `SOCIAL_PROFILES` as the single source for `Organization.sameAs` and the footer, no bare-domain social links, the `LANDING_FAQ` / `FAQ_PAGE_ONLY` split, `/sitemap.xml` and `/llms.txt` route coverage, the factual-only `/about` copy, and the `<Image>` dimension audit.

**Unticked — cannot be verified from the dev machine.** These need the code deployed to Amplify, or a human in a browser:

| Group | Criteria | Why it is blocked |
|---|---|---|
| Live HTTP | every `curl https://opticalmanager.in/...` check (canonical, sitemap, robots, `opengraph-image`, `x-powered-by`, `/llms.txt`, `/pricing` `/faq` `/about` returning 200 not 307) | Requires the deployed build |
| Auth flows | logged-in `/` → `/owner` / `/shop/dashboard` / `/admin`; logged-out `/` → landing | Requires a running app + real sessions |
| Third-party validators | Rich Results Test, Facebook Sharing Debugger, LinkedIn Post Inspector | External tools |
| Browser-only | `prefers-reduced-motion` emulation, React Profiler 0-renders-on-mousemove, view-source `opacity:0` / real stat figures, anchor scroll offsets, hero video playback, fact strip selectable text | Requires Chrome DevTools |
| Measurement | First Load JS baseline + post numbers, Lighthouse mobile vs. the §6.1 budget, GSC property + sitemap submission, Bing Webmaster Tools | Requires deploy + console access (see §11.6 on Next 16 no longer printing First Load JS) |

**One criterion is deliberately not met:** §4.5's deletion of `app/api/video/route.ts` and `public/landing/hero-intro.mp4` — see §11.2. The redundant `<source>` was removed instead, which is the actual performance fix.


---

## 12. Landing redesign (2026-12-30)

Supersedes the section layout and motion components described in phases 4 and 5.

| Area | Now |
|---|---|
| Navbar and footer | One `Navbar` and one `Footer` on every public and legal page |
| New page | `/how-it-works`, registered in `PUBLIC_ROUTES` and the `proxy.ts` allowlist |
| New sections | `FeaturesSection`, `WorkspacesSection`, `EvaSection`, `GrowthSection`, `HowItWorksSection` |
| Deleted | `FeaturesShowcase`, `DeepDive`, `StatsSection`, `ContinuousGridBackground`, `motion.tsx` |
| Assets | `public/landing/*` images are kept, as in section 11.2. The manifest still uses two of them. |

**Copy rules.** Eva claims map to `eva/` (read tools, bill scan, daily briefing, confirmation cards). Growth claims map to `services/ai-growth.service.ts` (six cohorts, 14-day shield). Low-risk edits asked of Eva save without a confirmation card, so the copy never says that everything needs approval.

**Open question.** `PRICING_MATRIX` does not say which plan includes Eva AI and the AI Growth Copilot, so no page states it.

## 13. Second design pass (2026-12-30)

Asked for by the owner after section 12 went live: smaller cards and type, no dark panels, more colour, motion and hover feedback.

| Area | Now |
|---|---|
| Scale | `max-w-6xl` pages, 1.9rem section headings, 14 to 15px body, 2.5rem buttons. The home page is about 30% shorter at 1440px |
| Colour | Four accents (`blue`, `teal`, `amber`, `rose`) and four page tones (`sky`, `mint`, `peach`, `blush`) in `landing.css`. No dark sections, the footer included |
| Background | `PageBackdrop`: a canvas net that bends towards the pointer, over colours that follow each section's `data-tone` |
| Cards | `.lp-card` with `data-glow` lifts, tints from the pointer and fills its icon tile. On phones the feature cards swipe sideways |
| Buttons | `.lp-btn-primary` shifts from blue to teal; `.lp-btn-secondary` fills from the pointer |
| Closing call to action | One slim row with a moving colour border |

New sections should use `Section` from `components/landing/ui.tsx`, so they get a tone, an anchor offset and the shared spacing.
