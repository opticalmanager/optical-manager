import { handleEvaTelemetryGet } from "@/eva/api/telemetryHandler";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleEvaTelemetryGet(request);
}
