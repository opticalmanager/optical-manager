import { handleEvaActionConfirmPost } from "@/eva/api/actionsHandler";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(
  request: Request,
  context: { params: Promise<{ actionId: string }> }
) {
  const { actionId } = await context.params;
  return handleEvaActionConfirmPost(request, actionId);
}
