import { ImageResponse } from "next/og";
import { SITE_NAME } from "@/lib/seo/site";

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";
export const OG_ALT =
  "Optical Manager — cloud billing, inventory and patient CRM software for optical stores";

const PILLS = [
  "GST Billing & POS",
  "Thermal Barcode Labels",
  "Rx Dioptre Tracking",
  "Offline-First PWA",
];

/**
 * Shared Open Graph / Twitter card renderer.
 *
 * `ImageResponse` supports flexbox plus a CSS subset only — no `grid`, no
 * external stylesheets. Everything below is inline flex.
 */
export function renderOgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "linear-gradient(135deg, #0a52c3 0%, #12306e 48%, #0f172a 100%)",
          color: "#ffffff",
          fontFamily: "sans-serif",
          position: "relative",
        }}
      >
        {/* Top brand row */}
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 62,
              height: 62,
              borderRadius: 16,
              background: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 30,
              fontWeight: 800,
              color: "#0a52c3",
              letterSpacing: -1,
            }}
          >
            OM
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: -0.5 }}>
              {SITE_NAME}
            </div>
            <div style={{ fontSize: 18, color: "#9dbcf5" }}>
              opticalmanager.in
            </div>
          </div>
        </div>

        {/* Headline block */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div
            style={{
              fontSize: 64,
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: -2,
              maxWidth: 940,
            }}
          >
            Optical Store Billing, Inventory &amp; Patient CRM
          </div>
          <div style={{ fontSize: 26, color: "#c7d7f5", maxWidth: 900 }}>
            Built for Indian optical retail — one platform for billing, stock and
            prescriptions.
          </div>
        </div>

        {/* Capability pills */}
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
          {PILLS.map((pill) => (
            <div
              key={pill}
              style={{
                display: "flex",
                alignItems: "center",
                padding: "12px 22px",
                borderRadius: 999,
                background: "rgba(255,255,255,0.14)",
                border: "1px solid rgba(255,255,255,0.28)",
                fontSize: 22,
                fontWeight: 600,
                color: "#e8f0ff",
              }}
            >
              {pill}
            </div>
          ))}
        </div>
      </div>
    ),
    OG_SIZE
  );
}
