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
    <section className="relative -mt-16 overflow-hidden bg-[linear-gradient(180deg,#dfeaff_0%,#eff5ff_55%,#ffffff_100%)] pt-24 pb-14 sm:pt-28 sm:pb-20 lg:pt-32 lg:pb-24">
      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid items-center gap-12 lg:grid-cols-[1fr_1.05fr] lg:gap-14">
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
              className="text-[2.6rem] sm:text-6xl lg:text-[3rem] xl:text-[3.55rem] font-bold leading-[1.04] tracking-[-0.04em] text-slate-900"
            >
              Everything Your <br />
              <span className="text-[#2563eb]">
                Optical Store
              </span>{" "}
              Needs.
            </motion.h1>

            {/* Subtitle */}
            <motion.p
              initial={{ y: 16 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.55, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="text-lg text-slate-600 leading-relaxed max-w-xl"
            >
              Billing, stock, prescriptions and orders in one place for modern
              opticians. Then Eva, your AI assistant, shows what needs you today
              and which customers to bring back.
            </motion.p>

            {/* CTA Buttons Row */}
            <motion.div
              initial={{ y: 16 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.55, delay: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="pt-1 flex flex-wrap items-center gap-3"
            >
              <TrialButton className={BTN_PRIMARY}>
                Request 14-day trial
                <ArrowRight className="size-4" aria-hidden="true" />
              </TrialButton>
              <Link href="/#contact" className={BTN_SECONDARY}>
                Book a live demo
              </Link>
              <InstallAppButton variant="hero" />
            </motion.div>

            {/* Citable fact strip */}
            <ul className="flex flex-wrap gap-x-5 gap-y-2 pt-3 text-[15px] text-slate-700">
              {HERO_FACTS.map((fact) => (
                <li key={fact} className="flex items-center gap-2">
                  <Check aria-hidden="true" className="size-4 shrink-0 text-[#2563eb]" />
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
