import { NextResponse } from "next/server";
import { gateway } from "ai";
import { requireAuth } from "@/lib/api/auth";
import type { GatewayModel } from "@/lib/pipeline/types";

const GATEWAY_MODELS_URL = "https://ai-gateway.vercel.sh/v1/models";

/** For each of the two lists: the editor works without one. */
const ANSWER_WITHIN_MS = 10_000;

/** Rejects when the time for a list is over. The gateway's own call takes no signal. */
function silence(): Promise<never> {
  const limit = AbortSignal.timeout(ANSWER_WITHIN_MS);
  return new Promise((_, reject) => {
    limit.addEventListener("abort", () => reject(limit.reason));
  });
}

async function fetchPublicModels(): Promise<GatewayModel[]> {
  const res = await fetch(GATEWAY_MODELS_URL, { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
  if (!res.ok) return [];
  const data = await res.json();
  const items = data?.data ?? [];
  return items
    .filter((m: { type?: string }) => m.type === "language")
    .map((m: { id: string; name?: string; owned_by?: string }) => ({
      id: m.id,
      name: m.name ?? m.id,
      provider: m.id.split("/")[0],
    }))
    .sort((a: GatewayModel, b: GatewayModel) => a.id.localeCompare(b.id));
}

export async function GET() {
  const authResult = await requireAuth();
  if ("error" in authResult) return authResult.error;

  const hasGatewayKey = Boolean(process.env.AI_GATEWAY_API_KEY);

  if (hasGatewayKey) {
    try {
      const { models: raw } = await Promise.race([gateway.getAvailableModels(), silence()]);
      const models: GatewayModel[] = raw
        .filter((m) => m.modelType === "language")
        .map((m) => ({
          id: m.id,
          name: m.name ?? m.id,
          provider: m.id.split("/")[0],
        }))
        .sort((a, b) => a.id.localeCompare(b.id));

      return NextResponse.json({ models });
    } catch {
      // Fall through to public models endpoint
    }
  }

  const models = await fetchPublicModels().catch(() => []);
  return NextResponse.json(models.length > 0 ? { models, fallback: true } : { models: [] });
}
