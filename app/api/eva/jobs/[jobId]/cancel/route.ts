import { handleEvaJobCancelPost } from "@/eva/api/jobsHandler";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  return handleEvaJobCancelPost(request, jobId);
}
