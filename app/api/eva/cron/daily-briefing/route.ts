import { handleEvaDailyBriefingCronPost } from "@/eva/api/insightsHandler";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleEvaDailyBriefingCronPost(request);
}
