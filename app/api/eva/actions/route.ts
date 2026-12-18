import { handleEvaActionsListGet } from "@/eva/api/actionsHandler";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleEvaActionsListGet(request);
}
