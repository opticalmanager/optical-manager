"use client";

import { useEffect, useRef } from "react";
import Lenis from "lenis";
import "./landing.css";

const GAP = 58;
const REACH = 190;

/**
 * The living background of the public pages, plus the pointer effects that
 * go with it. One component and one set of listeners, so the sections
 * themselves stay server rendered.
 *
 *  - a net on canvas that ripples slowly and lifts towards the pointer
 *  - page colours that drift to the `data-tone` of the section on screen
 *  - `--mx` / `--my` on the hovered `[data-glow]` element (cards, buttons)
 *  - smooth wheel scrolling (Lenis); touch keeps the phone's own scrolling
 *
 * Under reduced motion the net is drawn once and nothing else runs.
 */
export default function PageBackdrop() {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Page colour follows the section in the middle of the screen.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          if (isIntersecting) root.dataset.tone = (target as HTMLElement).dataset.tone;
        }
      },
      { rootMargin: "-45% 0px -54% 0px" }
    );
    document.querySelectorAll("main [data-tone]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mouse = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const pointer = { x: -999, y: -999, tx: -999, ty: -999 };
    let w = 0, h = 0, cols = 0, rows = 0;
    let xs = new Float32Array(0), ys = new Float32Array(0), heat = new Float32Array(0);

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      cols = Math.ceil(w / GAP) + 3;
      rows = Math.ceil(h / GAP) + 3;
      xs = new Float32Array(cols * rows);
      ys = new Float32Array(cols * rows);
      heat = new Float32Array(cols * rows);
    };

    const draw = (time: number) => {
      const t = time / 1000;
      // The net slides slower than the page, which gives it depth.
      const slide = (window.scrollY * 0.18) % GAP;
      pointer.x += (pointer.tx - pointer.x) * 0.16;
      pointer.y += (pointer.ty - pointer.y) * 0.16;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const bx = (c - 1) * GAP;
          const by = (r - 1) * GAP - slide + GAP;
          const x = bx + Math.sin(t * 0.55 + r * 0.55 + c * 0.2) * 7;
          const y = by + Math.cos(t * 0.5 + c * 0.5 + r * 0.25) * 7;
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          const near = Math.max(0, 1 - Math.hypot(dx, dy) / REACH);
          const pull = near * near * 0.3;
          xs[i] = x - dx * pull;
          ys[i] = y - dy * pull;
          heat[i] = near;
        }
      }

      ctx.clearRect(0, 0, w, h);
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(37, 99, 235, 0.14)";
      ctx.beginPath();
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          if (c) ctx.lineTo(xs[i], ys[i]);
          else ctx.moveTo(xs[i], ys[i]);
        }
      for (let c = 0; c < cols; c++)
        for (let r = 0; r < rows; r++) {
          const i = r * cols + c;
          if (r) ctx.lineTo(xs[i], ys[i]);
          else ctx.moveTo(xs[i], ys[i]);
        }
      ctx.stroke();

      // Threads and knots close to the pointer light up.
      for (let i = 0; i < heat.length; i++) {
        const glow = heat[i];
        if (glow <= 0) continue;
        ctx.strokeStyle = `rgba(37, 99, 235, ${glow * 0.42})`;
        ctx.fillStyle = `rgba(13, 148, 136, ${glow * 0.9})`;
        ctx.beginPath();
        if ((i + 1) % cols) {
          ctx.moveTo(xs[i], ys[i]);
          ctx.lineTo(xs[i + 1], ys[i + 1]);
        }
        if (i + cols < heat.length) {
          ctx.moveTo(xs[i], ys[i]);
          ctx.lineTo(xs[i + cols], ys[i + cols]);
        }
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(xs[i], ys[i], 1 + glow * 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    resize();
    draw(0);

    const onResize = () => {
      // Phones resize when the address bar hides; keep the net as it is.
      if (!mouse && window.innerWidth === w && window.innerHeight <= h) return;
      resize();
      draw(performance.now());
    };
    window.addEventListener("resize", onResize);
    if (still) return () => window.removeEventListener("resize", onResize);

    const lenis = mouse
      ? new Lenis({ duration: 0.9, anchors: true })
      : null;

    let frame = 0;
    let last = 0;
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop);
      lenis?.raf(time);
      if (time - last < 32) return;
      last = time;
      draw(time);
    };
    frame = requestAnimationFrame(loop);

    const onMove = (e: PointerEvent) => {
      if (pointer.tx < -900) {
        pointer.x = e.clientX;
        pointer.y = e.clientY;
      }
      pointer.tx = e.clientX;
      pointer.ty = e.clientY;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-glow], .lp-btn");
      if (!el) return;
      const box = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - box.left}px`);
      el.style.setProperty("--my", `${e.clientY - box.top}px`);
    };
    const onLeave = () => {
      pointer.tx = pointer.ty = -999;
    };
    if (mouse) {
      window.addEventListener("pointermove", onMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
    }

    return () => {
      cancelAnimationFrame(frame);
      lenis?.destroy();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <>
      <div ref={rootRef} data-tone="sky" aria-hidden="true" className="lp-backdrop print:hidden">
        <span className="lp-blob lp-blob-a" />
        <span className="lp-blob lp-blob-b" />
        <canvas ref={canvasRef} className="absolute inset-0 size-full" />
      </div>
      <span aria-hidden="true" className="lp-progress print:hidden" />
    </>
  );
}
