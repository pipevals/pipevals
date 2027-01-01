import { NextResponse } from "next/server";
import { isTooDeep, MAX_JSON_DEPTH } from "@/lib/json-depth";

type Json = Awaited<ReturnType<Request["json"]>>;

/**
 * The JSON of a request, or the answer that refuses it for its depth. A body
 * that isn't JSON counts as `otherwise`, for the route to judge.
 */
export async function readJson(
  request: Request,
  otherwise: Json = null,
): Promise<{ body: Json } | { error: NextResponse }> {
  const body = await request.json().catch(() => otherwise);
  if (isTooDeep(body)) {
    return {
      error: NextResponse.json(
        { error: `JSON may be nested at most ${MAX_JSON_DEPTH} levels deep` },
        { status: 400 },
      ),
    };
  }
  return { body };
}
