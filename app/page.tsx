import type { Metadata } from "next";
import {
  SITE_NAME,
  SITE_TITLE,
  SITE_DESCRIPTION,
  SITE_LOCALE,
} from "@/lib/seo/site";
import Navbar from "@/components/landing/Navbar";
import HeroSection from "@/components/landing/HeroSection";
import FeaturesShowcase from "@/components/landing/FeaturesShowcase";
import DeepDive from "@/components/landing/DeepDive";
import StatsSection from "@/components/landing/StatsSection";
import TrustSection from "@/components/landing/TrustSection";
import PricingSection from "@/components/landing/PricingSection";
import FaqSection from "@/components/landing/FaqSection";
import ContactSection from "@/components/landing/ContactSection";
import Footer from "@/components/landing/Footer";
import { StandaloneRedirect } from "@/components/landing/StandaloneRedirect";
import { ScrollProgress } from "@/components/landing/motion";
import ContinuousGridBackground from "@/components/landing/ContinuousGridBackground";
import { JsonLd } from "@/components/seo/JsonLd";
import { landingGraph } from "@/lib/seo/schema";
import { LANDING_FAQ } from "@/lib/seo/faq";

/**
 * Prerendered at build time and refreshed hourly.
 *
 * Authenticated visitors are redirected by `proxy.ts` (same destinations:
 * /admin, /shop/dashboard, /owner) — this page no longer needs
 * `force-dynamic` + `getCurrentUser()`, which was blocking CDN caching.
 */
export const revalidate = 3600;

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  // `openGraph` is shallow-merged — the whole object must be re-declared here.
  openGraph: {
    type: "website",
    url: "/",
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
};

export default function HomePage() {
  return (
    <main className="relative min-h-screen bg-white text-slate-900 selection:bg-blue-100 selection:text-blue-900">
      <JsonLd data={landingGraph(LANDING_FAQ)} />
      <ContinuousGridBackground />
      <ScrollProgress />
      <StandaloneRedirect />
      <Navbar />
      <HeroSection />
      <FeaturesShowcase />
      <DeepDive />
      <StatsSection />
      <TrustSection />
      <PricingSection />
      <FaqSection />
      <ContactSection />
      <Footer />
    </main>
  );
}
