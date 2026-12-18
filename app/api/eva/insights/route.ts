import { handleEvaInsightsGet } from "@/eva/api/insightsHandler";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleEvaInsightsGet(request);
}
