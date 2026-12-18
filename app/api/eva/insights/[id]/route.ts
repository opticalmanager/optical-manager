import { handleEvaInsightPatch } from "@/eva/api/insightsHandler";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleEvaInsightPatch(request, id);
}
