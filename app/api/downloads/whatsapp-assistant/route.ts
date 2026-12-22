import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const R2_BASE_URL = (
  process.env.DESKTOP_WA_UPDATES_URL ||
  "https://updates.opticalmanager.in/desktop-wa/"
).replace(/\/+$/, "");

const FALLBACK_EXE_PATH = "/downloads/Optical-Manager-WhatsApp-Assistant-Setup.exe";

function extractLatestInstallerFile(yamlText: string): string | null {
  const pathMatch = yamlText.match(/^path:\s*(.+)$/m);
  if (pathMatch?.[1]) {
    const clean = pathMatch[1].trim().replace(/^['"]|['"]$/g, "");
    if (clean.endsWith(".exe")) return clean;
  }

  const urlMatch = yamlText.match(/^\s*-\s*url:\s*(.+)$/m);
  if (urlMatch?.[1]) {
    const clean = urlMatch[1].trim().replace(/^['"]|['"]$/g, "");
    if (clean.endsWith(".exe")) return clean;
  }

  return null;
}

export async function GET(request: Request) {
  try {
    const res = await fetch(`${R2_BASE_URL}/latest.yml`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(5000),
    });

    if (res.ok) {
      const yaml = await res.text();
      const installerFile = extractLatestInstallerFile(yaml);
      if (installerFile) {
        const encoded = installerFile
          .split("/")
          .map((seg) => encodeURIComponent(seg))
          .join("/");
        return NextResponse.redirect(`${R2_BASE_URL}/${encoded}`, { status: 302 });
      }
    }
  } catch (err) {
    console.warn("[download/whatsapp-assistant] R2 lookup failed, using fallback:", err);
  }

  const fallbackUrl = new URL(FALLBACK_EXE_PATH, request.url);
  return NextResponse.redirect(fallbackUrl, { status: 302 });
}
