import {
  handleEvaPreferencesGet,
  handleEvaPreferencesPut,
} from "@/eva/api/insightsHandler";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleEvaPreferencesGet(request);
}

export async function PUT(request: Request) {
  return handleEvaPreferencesPut(request);
}
