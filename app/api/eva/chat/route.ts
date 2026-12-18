import { handleEvaChatPost } from "@/eva/api/chatHandler";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  return handleEvaChatPost(request);
}
