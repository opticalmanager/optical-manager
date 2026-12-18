import { handleEvaTranscribePost } from "@/eva/api/transcribeHandler";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: Request) {
  return handleEvaTranscribePost(request);
}
