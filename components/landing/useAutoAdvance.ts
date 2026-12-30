"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Steps through `count` items while the element is on screen.
 * Stops for good once the visitor picks an item, pauses on hover or focus,
 * and never starts under reduced motion.
 */
export function useAutoAdvance<T extends HTMLElement>(count: number, everyMs: number) {
  const ref = useRef<T>(null);
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || picked || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let visible = false;
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    }, { threshold: 0.35 });
    io.observe(el);

    const timer = window.setInterval(() => {
      if (!visible || document.hidden || el.matches(":hover, :focus-within")) return;
      setActive((i) => (i + 1) % count);
    }, everyMs);

    return () => {
      io.disconnect();
      window.clearInterval(timer);
    };
  }, [count, everyMs, picked]);

  const pick = (index: number) => {
    setPicked(true);
    setActive(index);
  };

  return { ref, active, pick };
}
