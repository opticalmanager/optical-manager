"use client";

import {
  motion,
  useScroll,
  useSpring,
  useInView,
  useReducedMotion,
  type Variants,
} from "framer-motion";
import React, { useRef, useEffect, ReactNode } from "react";

/**
 * Top Scroll Progress Bar (Vercel/Linear style)
 */
export function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 30,
    restDelta: 0.001,
  });

  return (
    <motion.div
      className="fixed top-0 left-0 right-0 h-[2.5px] bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-500 origin-left z-[100] pointer-events-none"
      style={{ scaleX }}
    />
  );
}

/**
 * FadeIn on Scroll with directional support and spring-like curves
 */
export function FadeIn({
  children,
  delay = 0,
  direction = "up",
  className = "",
  distance = 32,
  duration = 0.65,
  once = true,
}: {
  children: ReactNode;
  delay?: number;
  direction?: "up" | "down" | "left" | "right" | "none";
  className?: string;
  distance?: number;
  duration?: number;
  once?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const isInView = useInView(ref, { once, margin: "-60px" });
  const prefersReduced = useReducedMotion();

  const getOffset = () => {
    switch (direction) {
      case "up":
        return { y: distance, x: 0 };
      case "down":
        return { y: -distance, x: 0 };
      case "left":
        return { x: distance, y: 0 };
      case "right":
        return { x: -distance, y: 0 };
      default:
        return { x: 0, y: 0 };
    }
  };

  const offset = getOffset();

  // Reduced motion: render the final state immediately, no transform, no opacity gate.
  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, ...offset }}
      animate={isInView ? { opacity: 1, x: 0, y: 0 } : { opacity: 0, ...offset }}
      transition={{
        duration,
        delay,
        ease: [0.16, 1, 0.3, 1], // easeOutExpo / industrial feel
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Orchestrated Stagger Container
 */
export function StaggerContainer({
  children,
  staggerDelay = 0.1,
  className = "",
}: {
  children: ReactNode;
  staggerDelay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const isInView = useInView(ref, { once: true, margin: "-50px" });

  return (
    <motion.div
      ref={ref}
      initial="hidden"
      animate={isInView ? "visible" : "hidden"}
      variants={{
        visible: {
          transition: {
            staggerChildren: staggerDelay,
          },
        },
        hidden: {},
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export const staggerItem: Variants = {
  hidden: { opacity: 0, y: 24 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.55,
      ease: "easeOut",
    },
  },
};

/**
 * Client wrapper for a single staggered child.
 *
 * Extracted so `FeaturesShowcase`, `StatsSection` and `TrustSection`
 * can stay server components — they no longer need `"use client"` or a direct
 * `framer-motion` import.
 */
export function StaggerItem({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div variants={staggerItem} className={className}>
      {children}
    </motion.div>
  );
}

/**
 * Interactive 3D Card Hover Effect (subtle perspective tilt & lighting glow)
 */
export function TiltCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion();

  /**
   * Writes CSS custom properties straight to the DOM node — **zero React
   * renders per mousemove** (the previous implementation called three
   * `useState` setters on every pointer event).
   */
  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el || prefersReduced) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    el.style.setProperty(
      "--tilt-x",
      `${((y - rect.height / 2) / (rect.height / 2)) * -5}deg`
    );
    el.style.setProperty(
      "--tilt-y",
      `${((x - rect.width / 2) / (rect.width / 2)) * 5}deg`
    );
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
      {/* Dynamic Cursor Spotlight Overlay */}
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

/**
 * Animated Numerical Counter (Runs smoothly when in view)
 */
export function AnimatedCounter({
  value,
  prefix = "",
  suffix = "",
  decimals = 0,
  duration = 1.6,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  duration?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const isInView = useInView(ref, { once: true, margin: "-40px" });
  const prefersReduced = useReducedMotion();

  /**
   * Drives the DOM node directly instead of React state.
   *
   * The SSR HTML therefore contains the **real** figure (previously it read
   * "0+"), and the count-up costs zero React renders instead of ~96.
   */
  useEffect(() => {
    const el = ref.current;
    if (!el || !isInView || prefersReduced) return;

    let raf = 0;
    let start: number | null = null;

    const step = (timestamp: number) => {
      if (start === null) start = timestamp;
      const progress = Math.min((timestamp - start) / (duration * 1000), 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = `${prefix}${(eased * value).toFixed(decimals)}${suffix}`;
      if (progress < 1) {
        raf = requestAnimationFrame(step);
      } else {
        el.textContent = `${prefix}${value.toFixed(decimals)}${suffix}`;
      }
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [isInView, value, duration, prefix, suffix, decimals, prefersReduced]);

  return (
    <span ref={ref} className="tabular-nums">
      {prefix}
      {value.toFixed(decimals)}
      {suffix}
    </span>
  );
}
