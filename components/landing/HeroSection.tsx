"use client";

import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import TrialButton from "./TrialButton";
import { BTN_PRIMARY, BTN_SECONDARY } from "./ui";
import { InstallAppButton } from "./InstallAppButton";
import HeroVideoPlayer from "./HeroVideoPlayer";
import { motion } from "framer-motion";

/**
 * Citable fact strip (GEO/AEO).
 *
 * Each entry is a real DOM text node — not an image, not a pseudo-element —
 * so answer engines can extract it from the raw HTML. Every statement is
 * verifiable against shipped behaviour or published pricing.
 */
const HERO_FACTS = [
  "₹499 per shop, per month",
  "GST bills with many tax rates",
  "Works without internet",
  "Made in New Delhi",
];

export default function HeroSection() {
  return (
    <section data-tone="sky" className="relative -mt-16 overflow-x-clip pt-24 pb-12 sm:pt-28 sm:pb-16">
      <div className="relative max-w-6xl mx-auto px-4 sm:px-6">
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.08fr] lg:gap-12">
          {/* Left: Text content with entrance stagger */}
          <div className="space-y-4 sm:space-y-5">
            {/*
              LCP element. Entrance animation animates `y` ONLY — never
              `opacity` — so the headline is painted at full opacity on the
              first frame instead of waiting for the framer-motion bundle.
            */}
            <motion.h1
              initial={{ y: 16 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="text-[2.2rem] sm:text-5xl lg:text-[2.7rem] xl:text-5xl font-bold leading-[1.08] tracking-[-0.035em] text-slate-900"
            >
              Everything Your <br />
              <span className="lp-ink">
                Optical Store
              </span>{" "}
              Needs.
            </motion.h1>

            {/* Subtitle */}
            <motion.p
              initial={{ y: 16 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.55, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="text-base text-slate-600 leading-relaxed max-w-lg"
            >
              Bill faster, track every frame and keep every prescription in one
              place. Eva, your AI assistant, tells you what needs attention
              today and which customers to bring back.
            </motion.p>

            {/* CTA Buttons Row */}
            <motion.div
              initial={{ y: 16 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.55, delay: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="pt-1 flex flex-wrap items-center gap-3"
            >
              <TrialButton className={BTN_PRIMARY}>
                Get your 14-day trial
                <ArrowRight className="lp-arrow size-4" aria-hidden="true" />
              </TrialButton>
              <Link href="/#contact" className={BTN_SECONDARY}>
                Book a live demo
              </Link>
              <InstallAppButton variant="hero" />
            </motion.div>

            {/* Citable fact strip */}
            <ul className="flex flex-wrap gap-x-4 gap-y-1.5 pt-2 text-sm text-slate-700">
              {HERO_FACTS.map((fact) => (
                <li key={fact} className="flex items-center gap-2">
                  <Check aria-hidden="true" className="size-4 shrink-0 text-[#0d9488]" />
                  {fact}
                </li>
              ))}
            </ul>
          </div>

          {/* Right: Interactive Product Video Preview */}
          <motion.div
            initial={{ y: 16 }}
            animate={{ y: 0 }}
            transition={{ duration: 0.65, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative pt-3 pb-2 sm:pt-5 sm:pb-3"
          >
            <HeroVideoPlayer />
          </motion.div>
        </div>
      </div>
    </section>
  );
}
