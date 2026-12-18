"use client";

import React, { useEffect, useRef } from "react";

interface EvaVoiceWaveformProps {
  frequencyDataRef: React.MutableRefObject<Uint8Array>;
  isActive: boolean;
  className?: string;
}

export function EvaVoiceWaveform({
  frequencyDataRef,
  isActive,
  className = "",
}: EvaVoiceWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const barCount = 32;
    const smoothed = new Float32Array(barCount);
    let rafId = 0;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;

      if (width > 0 && height > 0) {
        const targetW = Math.round(width * dpr);
        const targetH = Math.round(height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);

        const freq = frequencyDataRef.current;
        const halfBars = barCount / 2;
        const gap = Math.max(2, Math.floor(width / (barCount * 2.6)));
        const barWidth = Math.max(
          2.5,
          Math.min(4.5, (width - gap * (barCount - 1)) / barCount)
        );
        const totalBarsWidth = barCount * barWidth + (barCount - 1) * gap;
        const startX = (width - totalBarsWidth) / 2;
        const centerY = height / 2;

        const gradient = ctx.createLinearGradient(startX, 0, startX + totalBarsWidth, 0);
        gradient.addColorStop(0, "#38bdf8");
        gradient.addColorStop(0.5, "#6366f1");
        gradient.addColorStop(1, "#8b5cf6");
        ctx.fillStyle = gradient;

        for (let i = 0; i < barCount; i++) {
          const distFromCenter = Math.abs(i - (halfBars - 0.5)) / halfBars;
          const binIdx = Math.min(
            freq.length - 1,
            Math.floor(distFromCenter * Math.min(freq.length - 1, 24))
          );
          const raw = isActive ? (freq[binIdx] || 0) / 255 : 0;
          const target = Math.max(0.08, Math.pow(raw, 0.85));

          // Smooth spring-like rise & gentle decay
          smoothed[i] += (target - smoothed[i]) * (target > smoothed[i] ? 0.36 : 0.16);

          const maxBarH = height * 0.84;
          const barH = Math.max(4, smoothed[i] * maxBarH);
          const x = startX + i * (barWidth + gap);
          const y = centerY - barH / 2;
          const radius = barWidth / 2;

          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, barH, radius);
          ctx.fill();
        }
      }

      if (isActive) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [frequencyDataRef, isActive]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Live voice waveform"
      className={`w-full h-9 block ${className}`}
    />
  );
}
