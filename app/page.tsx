import type { Metadata } from "next";
import {
  SITE_NAME,
  SITE_TITLE,
  SITE_DESCRIPTION,
  SITE_LOCALE,
} from "@/lib/seo/site";
import PageBackdrop from "@/components/landing/PageBackdrop";
import Navbar from "@/components/landing/Navbar";
import HeroSection from "@/components/landing/HeroSection";
import FeaturesSection from "@/components/landing/FeaturesSection";
import WorkspacesSection from "@/components/landing/WorkspacesSection";
import EvaSection from "@/components/landing/EvaSection";
import GrowthSection from "@/components/landing/GrowthSection";
import HowItWorksSection from "@/components/landing/HowItWorksSection";
import TrustSection from "@/components/landing/TrustSection";
import PricingSection from "@/components/landing/PricingSection";
import FaqSection from "@/components/landing/FaqSection";
import ContactSection from "@/components/landing/ContactSection";
import Footer from "@/components/landing/Footer";
import { StandaloneRedirect } from "@/components/landing/StandaloneRedirect";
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
    <div className="relative isolate min-h-screen text-slate-900 selection:bg-blue-100">
      <JsonLd data={landingGraph(LANDING_FAQ)} />
      <StandaloneRedirect />
      <PageBackdrop />
      <Navbar />
      <main>
      <HeroSection />
      <FeaturesSection />
      <WorkspacesSection />
      <EvaSection />
      <GrowthSection />
      <HowItWorksSection />
      <TrustSection />
      <PricingSection />
      <FaqSection />
      <ContactSection />
      </main>
      <Footer />
    </div>
  );
}
