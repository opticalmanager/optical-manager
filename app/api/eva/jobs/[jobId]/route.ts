import { handleEvaJobGet } from "@/eva/api/jobsHandler";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  return handleEvaJobGet(request, jobId);
}
