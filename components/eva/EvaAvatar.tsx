"use client";

import React from "react";
import "@/components/eva/eva-animations.css";

export type EvaAvatarSize = "xs" | "sm" | "md" | "lg" | "hero";
export type EvaAvatarState =
  | "idle"
  | "thinking"
  | "streaming"
  | "success"
  | "listening";

interface EvaAvatarProps {
  size?: EvaAvatarSize;
  state?: EvaAvatarState;
  audioLevel?: number;
  showAura?: boolean;
  interactive?: boolean;
  className?: string;
}

const SIZE_PX: Record<EvaAvatarSize, number> = {
  xs: 24,
  sm: 32,
  md: 44,
  lg: 64,
  hero: 128,
};

export function EvaAvatar({
  size = "sm",
  state = "idle",
  audioLevel = 0,
  showAura = false,
  interactive = false,
  className = "",
}: EvaAvatarProps) {
  const px = SIZE_PX[size];
  const isHero = size === "hero";
  const useLargeAsset = size === "lg" || size === "hero";
  const src = useLargeAsset
    ? "/images/eva/eva-mascot.png"
    : "/images/eva/eva-mascot-sm.png";

  const clampedLevel = Math.max(0, Math.min(1, audioLevel));
  const motionClass =
    state === "thinking"
      ? "eva-anim-thinking"
      : state === "streaming"
        ? "eva-anim-streaming"
        : state === "listening"
          ? "eva-anim-listening"
          : state === "success"
            ? "eva-anim-success"
            : "eva-anim-idle";

  return (
    <div
      style={isHero ? undefined : { width: px, height: px }}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${
        isHero ? "w-24 h-24 sm:w-28 sm:h-28 xl:w-32 xl:h-32" : ""
      } ${interactive ? "eva-interactive cursor-pointer" : ""} ${className}`}
    >
      {/* Ambient Pastel Cyan-to-Violet Glow */}
      {(showAura ||
        state === "streaming" ||
        state === "thinking" ||
        state === "listening") && (
        <span
          aria-hidden="true"
          style={
            state === "listening"
              ? {
                  transform: `scale(${1 + clampedLevel * 0.24})`,
                  opacity: 0.6 + clampedLevel * 0.35,
                  transition: "transform 80ms ease-out, opacity 80ms ease-out",
                }
              : undefined
          }
          className={`pointer-events-none absolute -inset-2 rounded-full bg-linear-to-tr from-sky-300/45 via-indigo-300/35 to-violet-300/45 blur-md ${
            state === "streaming"
              ? "eva-anim-streaming"
              : state === "listening"
                ? ""
                : "eva-anim-aura"
          }`}
        />
      )}

      {/* Concentric Sonic Ripple Rings (Listening State) */}
      {state === "listening" && (
        <>
          <span
            aria-hidden="true"
            style={{
              transform: `scale(${1.04 + clampedLevel * 0.28})`,
              opacity: 0.38 + clampedLevel * 0.45,
              transition: "transform 75ms ease-out, opacity 75ms ease-out",
            }}
            className="pointer-events-none absolute inset-0 rounded-full border-2 border-sky-400/70"
          />
          <span
            aria-hidden="true"
            style={{
              transform: `scale(${1.12 + clampedLevel * 0.44})`,
              opacity: 0.22 + clampedLevel * 0.4,
              transition: "transform 110ms ease-out, opacity 110ms ease-out",
            }}
            className="pointer-events-none absolute inset-0 rounded-full border border-violet-400/60"
          />
        </>
      )}

      {/* Concentric Ripple Waves (Thinking State) */}
      {state === "thinking" && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full border border-sky-400/50 eva-anim-ripple"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full border border-violet-400/40 eva-anim-ripple-delayed"
          />
        </>
      )}

      {/* Translucent Glass Orb Backdrop */}
      {showAura && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full bg-linear-to-b from-white/85 via-sky-50/70 to-indigo-100/65 border border-white/90 shadow-[inset_0_2px_10px_rgba(255,255,255,0.9),0_8px_24px_rgba(79,70,229,0.12)] backdrop-blur-xs"
        />
      )}

      {/* Rotating Translucent Halo Ring (Thinking State) */}
      {state === "thinking" && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-0.5 rounded-full p-[2px] eva-anim-ring-spin"
          style={{
            background:
              "conic-gradient(from 0deg, rgba(56,189,248,0.85), rgba(99,102,241,0.2), rgba(167,139,250,0.85), rgba(56,189,248,0.15))",
            WebkitMask:
              "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
            WebkitMaskComposite: "xor",
            maskComposite: "exclude",
          }}
        />
      )}

      {/* Mascot Image */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="Eva AI"
        width={px}
        height={px}
        draggable={false}
        className={`relative z-10 w-[88%] h-[88%] object-contain drop-shadow-[0_4px_10px_rgba(37,99,235,0.18)] ${motionClass}`}
      />
    </div>
  );
}
