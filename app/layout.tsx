import type { Metadata } from "next";
import "./globals.css";
import { Inter } from "next/font/google";
import { cn } from "@/lib/utils";
import { Toaster } from "sonner";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { GoogleAnalytics } from "@/components/analytics/GoogleAnalytics";

import { ServiceWorkerRegistrar } from "@/components/providers/ServiceWorkerRegistrar";
import {
  SITE_URL,
  SITE_NAME,
  SITE_TITLE,
  SITE_DESCRIPTION,
  SITE_LOCALE,
  SITE_LANGUAGE,
} from "@/lib/seo/site";

const inter = Inter({ subsets: ['latin'], variable: '--font-sans' });

/**
 * Root metadata.
 *
 * Deliberately omitted (do not "fix" these):
 *  - `title.template`      → would re-suffix ~50 dashboard pages that already
 *                            hardcode "| Optical Manager".
 *  - `alternates.canonical`→ would be inherited by every dashboard page.
 *  - `openGraph.url`       → same inheritance problem; declared per public page.
 *  - `openGraph.images` / `twitter.images` → supplied by the file-based
 *                            `opengraph-image.tsx` / `twitter-image.tsx`
 *                            conventions, which outrank the metadata object.
 *  - `twitter.site`        → no verified X/Twitter handle exists.
 */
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
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-32x32.png", type: "image/png", sizes: "32x32" },
      { url: "/favicon-16x16.png", type: "image/png", sizes: "16x16" },
      { url: "/logo.svg", type: "image/svg+xml" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
    shortcut: ["/favicon.ico"],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Optical Manager",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang={SITE_LANGUAGE} data-scroll-behavior="smooth" className={cn("font-sans", inter.variable)} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <ServiceWorkerRegistrar />
        {children}
        <Toaster position="top-right" richColors />
        <SpeedInsights />
        <GoogleAnalytics />
      </body>
    </html>
  );
}
