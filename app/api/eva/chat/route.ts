import { handleEvaChatPost } from "@/eva/api/chatHandler";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleEvaChatPost(request);
}
