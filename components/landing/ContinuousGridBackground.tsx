"use client";

import { useEffect, useRef } from "react";
import {
  motion,
  useScroll,
  useSpring,
  useTransform,
  useReducedMotion,
} from "framer-motion";

/**
 * Continuous Industrial Grid Canvas for the entire Landing Page.
 * Unbroken 3.5rem (56px) precision grid with interactive cursor spotlight
 * and scroll-synchronized lighting beam across all sections.
 *
 * Performance: the spotlight is driven by CSS custom properties written
 * through a ref inside a single rAF tick — **zero React renders per pointer
 * move** (the previous version called `setState` on every `pointermove` and
 * re-bound both listeners whenever the hover flag flipped).
 */
export default function ContinuousGridBackground() {
  const spotlightRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();

  // Track global page scroll progress for the ambient lighting beam
  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 80,
    damping: 25,
    restDelta: 0.001,
  });

  // Calculate dynamic vertical position for the scroll spotlight beam (from 5% to 92% of page height)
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

    // Only bind mouse tracker on desktop pointing devices
    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      pending = { x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(flush);
    };

    const handlePointerLeave = () => {
      el.style.setProperty("--mo", "0");
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("mouseleave", handlePointerLeave);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("mouseleave", handlePointerLeave);
    };
  }, [prefersReduced]);

  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 pointer-events-none overflow-hidden z-0"
    >
      {/* Precision 56px (3.5rem) Continuous Industrial Grid Canvas */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#e2e8f0_1px,transparent_1px),linear-gradient(to_bottom,#e2e8f0_1px,transparent_1px)] bg-[size:3.5rem_3.5rem] opacity-45" />

      {/* Dynamic Cursor Spotlight (Follows mouse on desktop viewport) */}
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

      {/* Atmospheric Section Accent Washes */}
      {/* 1. Hero / Header Glow */}
      <div className="absolute top-0 inset-x-0 h-96 bg-gradient-to-b from-blue-50/60 via-transparent to-transparent pointer-events-none" />

      {/* 2. Mid-Page Features / Deep Dive Soft Accent Orbs */}
      <div className="absolute top-[20%] left-[-10rem] w-[32rem] h-[32rem] rounded-full bg-blue-300/10 blur-3xl pointer-events-none" />
      <div className="absolute top-[35%] right-[-10rem] w-[34rem] h-[34rem] rounded-full bg-indigo-300/10 blur-3xl pointer-events-none" />

      {/* 3. Stats / Metrics Soft Emerald Wash */}
      <div className="absolute top-[52%] left-1/2 -translate-x-1/2 w-[42rem] h-[26rem] rounded-full bg-emerald-300/10 blur-3xl pointer-events-none" />

      {/* 4. Pricing / Social Proof Soft Violet Wash */}
      <div className="absolute top-[70%] right-[-5rem] w-[36rem] h-[36rem] rounded-full bg-violet-300/10 blur-3xl pointer-events-none" />

      {/* Bottom Gentle Fadeout into Dark Footer */}
      <div className="absolute bottom-0 inset-x-0 h-40 bg-gradient-to-t from-slate-100/70 via-transparent to-transparent pointer-events-none" />
    </div>
  );
}
