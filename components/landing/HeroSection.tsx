"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Play, ArrowRight, ShieldCheck, Check } from "lucide-react";
import DemoRequestModal from "./DemoRequestModal";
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
  "Cloud software for optical stores in India",
  "₹499 per store per month · ₹4,999 per store per year",
  "GST-compliant billing with multi-rate invoices",
  "Works offline as an installable app",
  "Built in New Delhi, India",
];

export default function HeroSection() {
  const [isDemoModalOpen, setIsDemoModalOpen] = useState(false);

  return (
    <section className="relative overflow-hidden bg-transparent pt-4 pb-12 sm:pt-6 sm:pb-16 lg:pt-8 lg:pb-20">
      {/* Floating Gentle Depth Ambient Orbs */}
      <div className="absolute top-0 right-10 w-[28rem] h-[28rem] bg-blue-400/10 rounded-full blur-3xl pointer-events-none animate-orb-1" />
      <div className="absolute bottom-6 left-10 w-[22rem] h-[22rem] bg-indigo-300/15 rounded-full blur-3xl pointer-events-none animate-orb-2" />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid lg:grid-cols-2 gap-8 lg:gap-12 items-center">
          {/* Left: Text content with entrance stagger */}
          <div className="space-y-4 sm:space-y-5">
            {/* Top Micro-Pill Tag */}
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 border border-blue-200/80 shadow-2xs"
            >
              <span className="flex h-2 w-2 rounded-full bg-blue-600 animate-pulse" />
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700">
                Enterprise Optical POS &amp; CRM 2.0
              </span>
            </motion.div>

            {/*
              LCP element. Entrance animation animates `y` ONLY — never
              `opacity` — so the headline is painted at full opacity on the
              first frame instead of waiting for the framer-motion bundle.
            */}
            <motion.h1
              initial={{ y: 16 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="text-4xl sm:text-5xl lg:text-[3.5rem] font-extrabold leading-[1.12] tracking-tight text-slate-900"
            >
              Everything Your <br />
              <span className="bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 bg-clip-text text-transparent">
                Optical Store
              </span>{" "}
              Needs.
            </motion.h1>

            {/* Subtitle */}
            <motion.p
              initial={{ y: 16 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.55, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl font-medium"
            >
              The ultimate all-in-one operating system for modern opticians.
              Streamline billing, manage inventory with precision, and
              strengthen patient relationships.
            </motion.p>

            {/* CTA Buttons Row */}
            <motion.div
              initial={{ y: 16 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.55, delay: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="pt-1 flex flex-wrap items-center gap-3"
            >
              <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}>
                <Button 
                  size="lg" 
                  onClick={() => setIsDemoModalOpen(true)}
                  className="px-5 py-3 text-sm font-extrabold bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-lg shadow-blue-600/25 hover:shadow-xl hover:shadow-blue-600/35 transition-all gap-2 cursor-pointer h-11"
                >
                  <span>Request 14-Day Access</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </motion.div>

              <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}>
                <Button
                  variant="outline"
                  size="lg"
                  onClick={() => setIsDemoModalOpen(true)}
                  className="px-4.5 py-3 text-sm font-bold bg-white text-slate-800 border-slate-200 hover:border-slate-300 hover:bg-slate-50 rounded-xl shadow-2xs group cursor-pointer h-11"
                >
                  <Play className="w-4 h-4 mr-2 text-blue-600 group-hover:scale-110 transition-transform" />
                  <span>Book Live Demo</span>
                </Button>
              </motion.div>

              <InstallAppButton variant="hero" />
            </motion.div>

            {/* Citable fact strip — replaces the previous invented brand marquee */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.6, delay: 0.32 }}
              className="pt-6 border-t border-slate-200/70"
            >
              <div className="flex items-center gap-2 mb-3">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Built for Indian optical retail
                </p>
              </div>

              <ul className="grid gap-x-5 gap-y-1.5 sm:grid-cols-2">
                {HERO_FACTS.map((fact) => (
                  <li
                    key={fact}
                    className="flex items-start gap-1.5 text-[12px] font-semibold leading-snug text-slate-600"
                  >
                    <Check
                      aria-hidden="true"
                      className="mt-0.5 size-3.5 shrink-0 text-emerald-600"
                    />
                    <span>{fact}</span>
                  </li>
                ))}
              </ul>
            </motion.div>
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

      <DemoRequestModal
        isOpen={isDemoModalOpen}
        onClose={() => setIsDemoModalOpen(false)}
      />
    </section>
  );
}
