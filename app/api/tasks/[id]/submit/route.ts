import { NextResponse } from "next/server";
import { eq, and } from "drizzle-orm";
import { db } from "@/lib/db";
import { pipelineRuns, pipelines, tasks } from "@/lib/db/pipeline-schema";
import { requireAuth } from "@/lib/api/auth";
import { readJson } from "@/lib/api/body";
import { MAX_REVIEW_LENGTH } from "@/lib/pipeline/human-review-limits";
import { validateRubricResponse } from "@/lib/pipeline/rubric-validation";
import { jsonSize } from "@/lib/pipeline/step-size";
import type { RubricField } from "@/lib/pipeline/types";
import { silence } from "@/lib/silence";
import { resumeHook } from "workflow/api";

type RouteParams = { params: Promise<{ id: string }> };

/** For passing a review on to its run, whose row stays locked meanwhile. */
const PASS_ON_WITHIN_MS = 10_000;

export async function POST(request: Request, { params }: RouteParams) {
  const { id } = await params;
  const authResult = await requireAuth({ write: true });
  if ("error" in authResult) return authResult.error;

  // Look up the task with org verification
  const [task] = await db
    .select()
    .from(tasks)
    .innerJoin(pipelines, eq(tasks.pipelineId, pipelines.id))
    .where(and(eq(tasks.id, id), eq(pipelines.organizationId, authResult.organizationId)))
    .limit(1);

  if (!task) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }

  const json = await readJson(request);
  if ("error" in json) return json.error;
  const { body } = json;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Request body must be a JSON object" }, { status: 400 });
  }

  if (jsonSize(body, MAX_REVIEW_LENGTH) > MAX_REVIEW_LENGTH) {
    return NextResponse.json(
      { error: `A review can have up to ${MAX_REVIEW_LENGTH.toLocaleString("en-US")} characters` },
      { status: 400 },
    );
  }

  // Validate the submission against the rubric
  const rubric = task.task.rubric as unknown as RubricField[];
  const answers = body as Record<string, unknown>;
  const errors = validateRubricResponse(rubric, answers);
  if (errors.length > 0) {
    return NextResponse.json({ error: "Validation failed", details: errors }, { status: 400 });
  }
  const scores = Object.fromEntries(rubric.map(({ name }) => [name, answers[name]]));

  const { runId, nodeId, hookToken, reviewerIndex } = task.task;
  const reviewedBy = authResult.userId;
  const completedAt = new Date();

  let refusal: string | undefined;
  try {
    refusal = await db.transaction(async (tx) => {
      // Other reviews of this run, and a cancel, wait here until this one is stored.
      await tx
        .select({ id: pipelineRuns.id })
        .from(pipelineRuns)
        .where(eq(pipelineRuns.id, runId))
        .for("no key update");
      const reviews = await tx
        .select({ id: tasks.id, status: tasks.status, reviewedBy: tasks.reviewedBy })
        .from(tasks)
        .where(and(eq(tasks.runId, runId), eq(tasks.nodeId, nodeId)));

      const status = reviews.find((review) => review.id === id)?.status;
      if (status === "cancelled") return "Task was cancelled";
      if (status !== "pending") return "Task already completed";
      if (reviews.some((review) => review.reviewedBy === reviewedBy)) {
        return "You have already reviewed this step of the run. Another person has to do this one.";
      }

      await tx
        .update(tasks)
        .set({ status: "completed", response: scores, reviewedBy, completedAt })
        .where(eq(tasks.id, id));
      // Before the commit, so that a review that doesn't reach its run isn't
      // stored either. Nobody could send it again, and the run would wait for
      // it for ever.
      await Promise.race([
        resumeHook(hookToken, { reviewerId: reviewedBy, reviewerIndex, scores }),
        silence(PASS_ON_WITHIN_MS),
      ]);
    });
  } catch (error) {
    console.error("A review couldn't be saved and passed on to its run:", error);
    return NextResponse.json(
      {
        error:
          "The review couldn't be saved. Try again in a moment. If it keeps failing, cancel the run.",
      },
      { status: 503 },
    );
  }
  if (refusal) return NextResponse.json({ error: refusal }, { status: 409 });

  return NextResponse.json({ id, status: "completed", reviewedBy, completedAt });
}
